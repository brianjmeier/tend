use std::{
    io::{Read, Write},
    path::Path,
    time::Duration,
};

use serde::{Deserialize, Serialize};

const BRIDGE_UNAVAILABLE_MESSAGE: &str = "The Tend daemon bridge is unavailable.";
const INVALID_REQUEST_MESSAGE: &str = "The Tend daemon request is invalid.";
const MAX_REQUEST_BYTES: usize = 64 * 1024;
const MAX_CONTEXT_ID_LENGTH: usize = 256;
const MAX_ACTION_ID_LENGTH: usize = 64;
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

fn decode_path_identity(segment: &str) -> Option<String> {
    fn hex_digit(byte: u8) -> Option<u8> {
        match byte {
            b'0'..=b'9' => Some(byte - b'0'),
            b'a'..=b'f' => Some(byte - b'a' + 10),
            b'A'..=b'F' => Some(byte - b'A' + 10),
            _ => None,
        }
    }

    fn is_unescaped_uri_component_byte(byte: u8) -> bool {
        byte.is_ascii_alphanumeric()
            || matches!(
                byte,
                b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')'
            )
    }

    let encoded = segment.as_bytes();
    let mut decoded = Vec::with_capacity(encoded.len());
    let mut index = 0;
    while index < encoded.len() {
        if encoded[index] == b'%' {
            let high = hex_digit(*encoded.get(index + 1)?)?;
            let low = hex_digit(*encoded.get(index + 2)?)?;
            decoded.push((high << 4) | low);
            index += 3;
        } else {
            if !is_unescaped_uri_component_byte(encoded[index]) {
                return None;
            }
            decoded.push(encoded[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).ok()
}

fn is_bounded_opaque_identity(value: &str, maximum_length: usize) -> bool {
    !value.is_empty() && value.encode_utf16().count() <= maximum_length && !value.contains('\0')
}

fn is_context_action_path(path: &str) -> bool {
    if path.contains(['?', '#']) {
        return false;
    }
    let Some(route) = path.strip_prefix("/v1/contexts/") else {
        return false;
    };
    let Some((context_segment, action_segment)) = route.split_once("/actions/") else {
        return false;
    };
    if context_segment.contains('/') || action_segment.contains('/') {
        return false;
    }
    let Some(context_id) = decode_path_identity(context_segment) else {
        return false;
    };
    let Some(action_id) = decode_path_identity(action_segment) else {
        return false;
    };
    is_bounded_opaque_identity(&context_id, MAX_CONTEXT_ID_LENGTH)
        && is_bounded_opaque_identity(&action_id, MAX_ACTION_ID_LENGTH)
}

fn is_context_route(path: &str, suffix: &str) -> bool {
    if path.contains(['?', '#']) {
        return false;
    }
    let Some(context_segment) = path
        .strip_prefix("/v1/contexts/")
        .and_then(|route| route.strip_suffix(suffix))
    else {
        return false;
    };
    if context_segment.contains('/') {
        return false;
    }
    let Some(context_id) = decode_path_identity(context_segment) else {
        return false;
    };
    is_bounded_opaque_identity(&context_id, MAX_CONTEXT_ID_LENGTH)
}

fn is_context_board_path(path: &str) -> bool {
    is_context_route(path, "/board")
}

/// The built `tend.view.tsx` a context ships for its own region.
fn is_context_view_path(path: &str) -> bool {
    is_context_route(path, "/view")
}

fn is_session_artifact_route(path: &str, suffix: &str) -> bool {
    if path.contains(['?', '#']) {
        return false;
    }
    let Some(session_segment) = path
        .strip_prefix("/v1/sessions/")
        .and_then(|route| route.strip_suffix(suffix))
    else {
        return false;
    };
    if session_segment.contains('/') {
        return false;
    }
    let Some(session_id) = decode_path_identity(session_segment) else {
        return false;
    };
    is_bounded_opaque_identity(&session_id, MAX_CONTEXT_ID_LENGTH)
        && session_id.trim() == session_id
        && !session_id.chars().any(char::is_control)
}

fn is_session_artifact_path(path: &str) -> bool {
    is_session_artifact_route(path, "/artifacts")
}

fn is_session_artifact_interaction_path(path: &str) -> bool {
    is_session_artifact_route(path, "/artifacts/interactions")
}

fn is_session_artifact_marks_path(path: &str) -> bool {
    is_session_artifact_route(path, "/artifacts/marks")
}

fn validate_request(request: &DaemonRequest) -> Result<(), BridgeIssue> {
    let is_valid = match (
        request.method,
        request.path.as_str(),
        request.body.as_deref(),
    ) {
        (DaemonMethod::Get, "/v1/health" | "/v1/sessions", None) => true,
        (DaemonMethod::Get, path, None) => {
            is_session_artifact_path(path)
                || is_context_board_path(path)
                || is_context_view_path(path)
        }
        (DaemonMethod::Post, "/v1/context-builder/start", Some(body)) => body.is_empty(),
        // A context action may carry the bound inputs of the surface that
        // dispatched it. The body stays optional — a plain button still posts
        // nothing — so both the empty and the bounded form are valid here.
        (DaemonMethod::Post, path, Some(body)) if is_context_action_path(path) => {
            body.len() <= MAX_REQUEST_BYTES
        }
        // Canvas hand-back marks ride the same bounded-body rule as artifact
        // interactions — the daemon's route validator stays authoritative.
        (DaemonMethod::Post, path, Some(body))
            if is_session_artifact_interaction_path(path)
                || is_session_artifact_marks_path(path) =>
        {
            !body.is_empty() && body.len() <= MAX_REQUEST_BYTES
        }
        (
            DaemonMethod::Post,
            "/v1/sessions/create"
            | "/v1/sessions/transfer"
            | "/v1/sessions/archive"
            | "/v1/sessions/restore"
            | "/v1/sessions/revive"
            | "/v1/sessions/display-name",
            Some(body),
        ) => !body.is_empty() && body.len() <= MAX_REQUEST_BYTES,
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

pub fn round_trip(
    socket_path: &Path,
    request: &DaemonRequest,
) -> Result<DaemonResponse, BridgeIssue> {
    round_trip_classified(socket_path, request, Duration::from_secs(5))
        .map_err(RoundTripFailure::issue)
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
        BridgeIssue, DaemonMethod, DaemonRequest, DaemonResponse, MAX_REQUEST_BYTES,
        encode_request, parse_response, round_trip_classified, validate_request,
    };

    #[test]
    fn bridge_accepts_only_known_unary_method_and_path_pairs() {
        let valid_requests = [
            (DaemonMethod::Get, "/v1/health", None),
            (DaemonMethod::Get, "/v1/sessions", None),
            (DaemonMethod::Get, "/v1/sessions/agent-a/artifacts", None),
            (DaemonMethod::Get, "/v1/contexts/workers/board", None),
            // Same lesson as revive below: a GET the daemon now serves and this
            // arm does not name is a region that silently keeps the default
            // view, refused by the bridge rather than by the daemon.
            (DaemonMethod::Get, "/v1/contexts/workers/view", None),
            (
                DaemonMethod::Get,
                "/v1/contexts/team%2Freview/view",
                None,
            ),
            (
                DaemonMethod::Post,
                "/v1/sessions/create",
                Some(br#"{}"#.as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/sessions/transfer",
                Some(br#"{}"#.as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/sessions/archive",
                Some(br#"{}"#.as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/sessions/restore",
                Some(br#"{}"#.as_slice()),
            ),
            // A route the daemon serves and this arm forgets is a button that
            // does nothing, with the bridge — not the daemon — refusing it.
            // That has shipped before; revive gets its row on the way in.
            (
                DaemonMethod::Post,
                "/v1/sessions/revive",
                Some(br#"{}"#.as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/sessions/display-name",
                Some(br#"{}"#.as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/sessions/agent-a/artifacts/interactions",
                Some(br#"{}"#.as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/sessions/agent-a/artifacts/marks",
                Some(br#"{}"#.as_slice()),
            ),
        ];

        for (method, path, body) in valid_requests {
            assert_eq!(
                validate_request(&DaemonRequest {
                    method,
                    path: path.into(),
                    body: body.map(<[u8]>::to_vec),
                }),
                Ok(()),
                "expected {method:?} {path} to be allowed"
            );
        }

        let invalid_requests = [
            (DaemonMethod::Get, "/v1/canvas/stream", None),
            (DaemonMethod::Get, "/v1/sessions/archive", None),
            (DaemonMethod::Get, "/v1/sessions?context=one", None),
            (
                DaemonMethod::Get,
                "/v1/sessions/agent-a/artifacts?all=1",
                None,
            ),
            (
                DaemonMethod::Get,
                "/v1/sessions/agent-a/other/artifacts",
                None,
            ),
            (DaemonMethod::Get, "/v1/contexts/workers/board?live=1", None),
            (DaemonMethod::Post, "/v1/contexts/workers/board", None),
            (DaemonMethod::Get, "/v1/contexts//board", None),
            (DaemonMethod::Get, "/v1/contexts/workers/board/extra", None),
            (DaemonMethod::Get, "/v1/contexts/workers/view?live=1", None),
            (DaemonMethod::Post, "/v1/contexts/workers/view", None),
            (DaemonMethod::Get, "/v1/contexts//view", None),
            (DaemonMethod::Get, "/v1/contexts/workers/view/extra", None),
            (DaemonMethod::Get, "/v1/contexts/workers%00/view", None),
            (
                DaemonMethod::Post,
                "/v1/sessions/agent-a/artifacts/interactions/extra",
                Some(b"{}".as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/sessions/agent-a/artifacts/marks/extra",
                Some(b"{}".as_slice()),
            ),
            (
                DaemonMethod::Post,
                "/v1/sessions/agent-a/artifacts/marks",
                None,
            ),
            (
                DaemonMethod::Get,
                "/v1/sessions/agent-a/artifacts/marks",
                None,
            ),
            (DaemonMethod::Post, "/v1/unknown", Some(b"{}".as_slice())),
            (DaemonMethod::Get, "/v1/sessions/revive", None),
            (DaemonMethod::Post, "/v1/sessions/revive", None),
            (DaemonMethod::Post, "/v1/sessions/archive", None),
            (
                DaemonMethod::Post,
                "/v1/sessions/transfer",
                Some(b"".as_slice()),
            ),
        ];

        for (method, path, body) in invalid_requests {
            assert_eq!(
                validate_request(&DaemonRequest {
                    method,
                    path: path.into(),
                    body: body.map(<[u8]>::to_vec),
                }),
                Err(BridgeIssue {
                    code: "bridge-invalid-request",
                    message: "The Tend daemon request is invalid.",
                }),
                "expected {method:?} {path} to be rejected safely"
            );
        }
    }

    #[test]
    fn bridge_accepts_only_the_exact_empty_context_builder_start_request() {
        assert_eq!(
            validate_request(&DaemonRequest {
                method: DaemonMethod::Post,
                path: "/v1/context-builder/start".into(),
                body: Some(Vec::new()),
            }),
            Ok(()),
        );

        for request in [
            DaemonRequest {
                method: DaemonMethod::Get,
                path: "/v1/context-builder/start".into(),
                body: None,
            },
            DaemonRequest {
                method: DaemonMethod::Post,
                path: "/v1/context-builder/start".into(),
                body: None,
            },
            DaemonRequest {
                method: DaemonMethod::Post,
                path: "/v1/context-builder/start".into(),
                body: Some(br#"{}"#.to_vec()),
            },
        ] {
            assert_eq!(
                validate_request(&request),
                Err(BridgeIssue {
                    code: "bridge-invalid-request",
                    message: "The Tend daemon request is invalid.",
                }),
            );
        }
    }

    #[test]
    fn bridge_forwards_only_bounded_context_action_routes() {
        for path in [
            "/v1/contexts/workers/actions/start-worker",
            "/v1/contexts/team%2Freview/actions/start%20worker",
        ] {
            let request = DaemonRequest {
                method: DaemonMethod::Post,
                path: path.into(),
                body: Some(Vec::new()),
            };

            assert_eq!(validate_request(&request), Ok(()));
            let encoded = encode_request(&request).expect("encode context action request");
            let body_start = super::header_end(&encoded).expect("complete request headers");
            assert!(encoded.starts_with(format!("POST {path} HTTP/1.1\r\n").as_bytes()));
            assert!(
                encoded[..body_start]
                    .windows(b"Content-Length: 0\r\n".len())
                    .any(|window| window == b"Content-Length: 0\r\n")
            );
            assert!(encoded[body_start..].is_empty());
        }

        let overlong_context = "x".repeat(257);
        let overlong_action = "x".repeat(65);
        let invalid_paths = [
            "/v1/contexts/workers/actions/start-worker?retry=1".to_owned(),
            "/v1/contexts/workers/commands/start-worker".to_owned(),
            "/v1/contexts/workers/actions/start-worker/extra".to_owned(),
            "/v1/contexts//actions/start-worker".to_owned(),
            "/v1/contexts/workers/actions/".to_owned(),
            "/v1/contexts/workers%00/actions/start-worker".to_owned(),
            "/v1/contexts/workers/actions/%ZZ".to_owned(),
            format!("/v1/contexts/{overlong_context}/actions/start-worker"),
            format!("/v1/contexts/workers/actions/{overlong_action}"),
        ];

        for path in invalid_paths {
            for request in [
                DaemonRequest {
                    method: DaemonMethod::Post,
                    path: path.clone(),
                    body: Some(Vec::new()),
                },
                DaemonRequest {
                    method: DaemonMethod::Get,
                    path: path.clone(),
                    body: None,
                },
            ] {
                assert_eq!(
                    validate_request(&request),
                    Err(BridgeIssue::invalid_request()),
                    "expected {:?} {path} to be rejected",
                    request.method,
                );
            }
        }

        // An action may carry the answers of the surface that dispatched it.
        let answers = br#"{"data":{"task":"fix the flaky suite"}}"#;
        let bodied = DaemonRequest {
            method: DaemonMethod::Post,
            path: "/v1/contexts/workers/actions/start-worker".into(),
            body: Some(answers.to_vec()),
        };
        assert_eq!(validate_request(&bodied), Ok(()));
        let encoded = encode_request(&bodied).expect("encode bodied context action");
        let body_start = super::header_end(&encoded).expect("complete request headers");
        assert_eq!(&encoded[body_start..], answers.as_slice());

        for request in [
            DaemonRequest {
                method: DaemonMethod::Get,
                path: "/v1/contexts/workers/actions/start-worker".into(),
                body: None,
            },
            DaemonRequest {
                method: DaemonMethod::Post,
                path: "/v1/contexts/workers/actions/start-worker".into(),
                body: None,
            },
            DaemonRequest {
                method: DaemonMethod::Post,
                path: "/v1/contexts/workers/actions/start-worker".into(),
                body: Some(vec![b'x'; MAX_REQUEST_BYTES + 1]),
            },
        ] {
            assert_eq!(
                validate_request(&request),
                Err(BridgeIssue::invalid_request()),
            );
        }
    }

    #[test]
    fn bridge_forwards_only_bounded_context_board_get_routes() {
        for path in [
            "/v1/contexts/workers/board",
            "/v1/contexts/team%2Freview/board",
        ] {
            let request = DaemonRequest {
                method: DaemonMethod::Get,
                path: path.into(),
                body: None,
            };
            assert_eq!(validate_request(&request), Ok(()));
            let encoded = encode_request(&request).expect("encode context board request");
            assert!(encoded.starts_with(format!("GET {path} HTTP/1.1\r\n").as_bytes()));
        }

        let overlong_context = "x".repeat(257);
        let invalid_paths = [
            "/v1/contexts/workers/board?live=1".to_owned(),
            "/v1/contexts/workers/boards".to_owned(),
            "/v1/contexts/workers/board/extra".to_owned(),
            "/v1/contexts//board".to_owned(),
            "/v1/contexts/workers%00/board".to_owned(),
            "/v1/contexts/workers/%ZZ/board".to_owned(),
            format!("/v1/contexts/{overlong_context}/board"),
        ];

        for path in invalid_paths {
            assert_eq!(
                validate_request(&DaemonRequest {
                    method: DaemonMethod::Get,
                    path: path.clone(),
                    body: None,
                }),
                Err(BridgeIssue::invalid_request()),
                "expected GET {path} to be rejected",
            );
        }

        // The board route is GET-only; a POST to it (with or without a body)
        // never matches a POST allowlist arm.
        for body in [None, Some(br#"{}"#.to_vec())] {
            assert_eq!(
                validate_request(&DaemonRequest {
                    method: DaemonMethod::Post,
                    path: "/v1/contexts/workers/board".into(),
                    body,
                }),
                Err(BridgeIssue::invalid_request()),
            );
        }
    }

    #[test]
    fn bridge_rejects_raw_bytes_that_cannot_appear_in_encode_uri_component_segments() {
        for path in [
            "/v1/contexts/work ers/actions/start-worker",
            "/v1/contexts/work\ters/actions/start-worker",
            "/v1/contexts/work\r\nInjected: yes/actions/start-worker",
            "/v1/contexts/work\u{001f}ers/actions/start-worker",
            "/v1/contexts/wörkers/actions/start-worker",
            "/v1/contexts/workers/actions/start[worker]",
        ] {
            assert_eq!(
                validate_request(&DaemonRequest {
                    method: DaemonMethod::Post,
                    path: path.into(),
                    body: Some(Vec::new()),
                }),
                Err(BridgeIssue::invalid_request()),
                "expected raw request-target bytes in {path:?} to be rejected",
            );
        }
    }

    #[test]
    fn bridge_leaves_javascript_trim_semantics_to_the_daemon() {
        for path in [
            "/v1/contexts/%20workers/actions/start-worker",
            "/v1/contexts/workers/actions/start-worker%20",
            "/v1/contexts/%C2%85workers/actions/start-worker",
            "/v1/contexts/workers/actions/%EF%BB%BFstart-worker",
        ] {
            assert_eq!(
                validate_request(&DaemonRequest {
                    method: DaemonMethod::Post,
                    path: path.into(),
                    body: Some(Vec::new()),
                }),
                Ok(()),
                "expected {path} to reach the authoritative daemon validator",
            );
        }
    }

    #[test]
    fn bridge_bounds_opaque_post_bodies_without_parsing_session_models() {
        let at_limit = DaemonRequest {
            method: DaemonMethod::Post,
            path: "/v1/sessions/transfer".into(),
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
    }

    #[test]
    fn bridge_forwards_transfer_and_archive_payloads_exactly() {
        let cases = [
            (
                "/v1/sessions/transfer",
                br#"{"sessionId":"session-1","toContextId":"context-2"}"#.as_slice(),
            ),
            (
                "/v1/sessions/archive",
                br#"{"sessionId":"session-1"}"#.as_slice(),
            ),
        ];

        for (path, body) in cases {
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
}
