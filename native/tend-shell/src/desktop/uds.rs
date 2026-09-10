use std::{
    io::{Read, Write},
    path::Path,
    time::Duration,
};

use serde::{Deserialize, Serialize};

const BRIDGE_UNAVAILABLE_MESSAGE: &str = "The Tend daemon bridge is unavailable.";
const INVALID_REQUEST_MESSAGE: &str = "The Tend daemon request is invalid.";
use crate::request_limits::{REQUEST_BODY_BOUND as MAX_REQUEST_BYTES, MACHINE_UPLOAD_REQUEST_BODY_BOUND as MAX_MACHINE_UPLOAD_REQUEST_BYTES};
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

const DIAGNOSTIC_CONTEXT_BYTE_LIMIT: usize = 256;
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum DiagnosticDropReason {
    Invalid,
    UnsupportedVersion,
    Oversized,
}

#[derive(Clone, Debug, Default, Eq, PartialEq)]
enum DiagnosticOutcome {
    #[default]
    Absent,
    Valid(String),
    Dropped(DiagnosticDropReason),
}

/// Only the semantic decoder can construct a parent; rejected values are not retained.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct DiagnosticContext(DiagnosticOutcome);

#[derive(Default)]
struct DiagnosticDropCounters([std::sync::atomic::AtomicU64; 3]);

impl DiagnosticDropCounters {
    fn increment(&self, reason: DiagnosticDropReason) {
        use std::sync::atomic::Ordering::Relaxed;
        let index = match reason {
            DiagnosticDropReason::Invalid => 0,
            DiagnosticDropReason::UnsupportedVersion => 1,
            DiagnosticDropReason::Oversized => 2,
        };
        #[allow(clippy::let_underscore_must_use, reason = "the update closure always returns Some, so the atomic update cannot fail")]
        let _ = self.0[index].fetch_update(Relaxed, Relaxed, |count| Some(count.saturating_add(1)));
    }
}

static DIAGNOSTIC_DROPS: DiagnosticDropCounters = DiagnosticDropCounters([
    std::sync::atomic::AtomicU64::new(0),
    std::sync::atomic::AtomicU64::new(0),
    std::sync::atomic::AtomicU64::new(0),
]);

fn diagnostic_string_bytes(value: &str) -> usize {
    let mut bytes = 2;
    for character in value.chars() {
        bytes += match character {
            '"' | '\\' | '\u{8}' | '\t' | '\n' | '\u{c}' | '\r' => 2,
            '\u{0}'..='\u{1f}' => 6,
            _ => character.len_utf8(),
        };
        if bytes > DIAGNOSTIC_CONTEXT_BYTE_LIMIT {
            return DIAGNOSTIC_CONTEXT_BYTE_LIMIT + 1;
        }
    }
    bytes
}

// Count the decoded JS number's compact representation without expanding huge exponents.
fn diagnostic_number_bytes(value: f64) -> usize {
    if value == 0.0 {
        return 1;
    }
    if !value.is_finite() {
        return 4;
    }
    let negative = usize::from(value.is_sign_negative());
    let scientific = format!("{:e}", value.abs());
    #[allow(clippy::expect_used, reason = "`{:e}` always renders a finite float as mantissa, `e`, exponent")]
    let (mantissa, exponent) = scientific.split_once('e').expect("scientific number");
    #[allow(clippy::expect_used, reason = "the exponent `{:e}` rendered is a decimal integer")]
    let exponent: i32 = exponent.parse().expect("scientific exponent");
    let digits = mantissa.bytes().filter(|byte| *byte != b'.').count();
    let point = exponent + 1;
    negative
        + if point > 0 && point <= 21 {
            if point as usize >= digits {
                point as usize
            } else {
                digits + 1
            }
        } else if point <= 0 && point > -6 {
            2 + (-point) as usize + digits
        } else {
            digits + usize::from(digits > 1) + 2 + exponent.unsigned_abs().to_string().len()
        }
}

#[derive(Default)]
struct DiagnosticScalar {
    scalar: bool,
    bytes: usize,
    version: Option<u64>,
    parent: Option<String>,
}

impl DiagnosticScalar {
    fn number(value: f64) -> Self {
        Self {
            scalar: true,
            bytes: diagnostic_number_bytes(value),
            version: (value >= 0.0 && value <= MAX_SAFE_INTEGER && value.fract() == 0.0)
                .then_some(value as u64),
            parent: None,
        }
    }
    fn other(bytes: usize) -> Self {
        Self {
            scalar: true,
            bytes,
            ..Self::default()
        }
    }
}

impl<'de> Deserialize<'de> for DiagnosticScalar {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ScalarVisitor;
        impl<'de> serde::de::Visitor<'de> for ScalarVisitor {
            type Value = DiagnosticScalar;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("an optional diagnostic scalar")
            }
            fn visit_str<E: serde::de::Error>(self, value: &str) -> Result<Self::Value, E> {
                Ok(DiagnosticScalar {
                    scalar: true,
                    bytes: diagnostic_string_bytes(value),
                    version: None,
                    parent: (value.len() == 55).then(|| value.to_owned()),
                })
            }
            fn visit_bool<E: serde::de::Error>(self, value: bool) -> Result<Self::Value, E> {
                Ok(DiagnosticScalar::other(if value { 4 } else { 5 }))
            }
            fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
                Ok(DiagnosticScalar::other(4))
            }
            fn visit_i64<E: serde::de::Error>(self, value: i64) -> Result<Self::Value, E> {
                Ok(DiagnosticScalar::number(value as f64))
            }
            fn visit_u64<E: serde::de::Error>(self, value: u64) -> Result<Self::Value, E> {
                Ok(DiagnosticScalar::number(value as f64))
            }
            fn visit_f64<E: serde::de::Error>(self, value: f64) -> Result<Self::Value, E> {
                Ok(DiagnosticScalar::number(value))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut sequence: A,
            ) -> Result<Self::Value, A::Error> {
                while sequence.next_element::<serde::de::IgnoredAny>()?.is_some() {}
                Ok(DiagnosticScalar::default())
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                mut map: A,
            ) -> Result<Self::Value, A::Error> {
                while map
                    .next_entry::<serde::de::IgnoredAny, serde::de::IgnoredAny>()?
                    .is_some()
                {}
                Ok(DiagnosticScalar::default())
            }
        }
        deserializer.deserialize_any(ScalarVisitor)
    }
}

#[derive(Deserialize)]
#[serde(field_identifier)]
enum DiagnosticField {
    #[serde(rename = "schemaVersion")]
    Version,
    #[serde(rename = "traceparent")]
    Parent,
    #[serde(other)]
    Unknown,
}

fn diagnostic_parent_valid(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 55
        && &bytes[..3] == b"00-"
        && bytes[35] == b'-'
        && bytes[52] == b'-'
        && matches!(&bytes[53..], b"00" | b"01")
        && [&bytes[3..35], &bytes[36..52]].iter().all(|id| {
            id.iter()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
                && id.iter().any(|byte| *byte != b'0')
        })
}

impl<'de> Deserialize<'de> for DiagnosticContext {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ContextVisitor;
        fn invalid() -> DiagnosticContext {
            DiagnosticContext(DiagnosticOutcome::Dropped(DiagnosticDropReason::Invalid))
        }
        impl<'de> serde::de::Visitor<'de> for ContextVisitor {
            type Value = DiagnosticContext;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("optional diagnostic context")
            }
            fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
                Ok(invalid())
            }
            fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<Self::Value, E> {
                Ok(invalid())
            }
            fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<Self::Value, E> {
                Ok(invalid())
            }
            fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<Self::Value, E> {
                Ok(invalid())
            }
            fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<Self::Value, E> {
                Ok(invalid())
            }
            fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<Self::Value, E> {
                Ok(invalid())
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut sequence: A,
            ) -> Result<Self::Value, A::Error> {
                while sequence.next_element::<serde::de::IgnoredAny>()?.is_some() {}
                Ok(invalid())
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                mut map: A,
            ) -> Result<Self::Value, A::Error> {
                let (mut version, mut parent) = (None, None);
                let mut wrong_keys = false;
                while let Some(field) = map.next_key::<DiagnosticField>()? {
                    match field {
                        DiagnosticField::Version => {
                            let value = map.next_value::<DiagnosticScalar>()?;
                            if version.replace(value).is_some() {
                                wrong_keys = true;
                            }
                        }
                        DiagnosticField::Parent => {
                            let value = map.next_value::<DiagnosticScalar>()?;
                            if parent.replace(value).is_some() {
                                wrong_keys = true;
                            }
                        }
                        DiagnosticField::Unknown => {
                            wrong_keys = true;
                            map.next_value::<serde::de::IgnoredAny>()?;
                        }
                    }
                }
                let (Some(version), Some(parent)) = (version, parent) else {
                    return Ok(invalid());
                };
                if wrong_keys || !version.scalar || !parent.scalar {
                    return Ok(invalid());
                }
                let outcome = if 33 + version.bytes + parent.bytes > DIAGNOSTIC_CONTEXT_BYTE_LIMIT {
                    DiagnosticOutcome::Dropped(DiagnosticDropReason::Oversized)
                } else if let Some(version) = version.version {
                    if version != 1 {
                        DiagnosticOutcome::Dropped(DiagnosticDropReason::UnsupportedVersion)
                    } else if let Some(parent) =
                        parent.parent.filter(|value| diagnostic_parent_valid(value))
                    {
                        DiagnosticOutcome::Valid(parent)
                    } else {
                        DiagnosticOutcome::Dropped(DiagnosticDropReason::Invalid)
                    }
                } else {
                    DiagnosticOutcome::Dropped(DiagnosticDropReason::Invalid)
                };
                Ok(DiagnosticContext(outcome))
            }
        }
        deserializer.deserialize_any(ContextVisitor)
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DaemonRequest {
    pub method: DaemonMethod,
    pub path: String,
    pub body: Option<Vec<u8>>,
    #[serde(default)]
    pub diagnostics: DiagnosticContext,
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
    encode_request_with_counters(request, &DIAGNOSTIC_DROPS)
}

fn encode_request_with_counters(
    request: &DaemonRequest,
    counters: &DiagnosticDropCounters,
) -> Result<Vec<u8>, BridgeIssue> {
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
    encoded.extend_from_slice(b"Accept: application/json, application/x-tend-objects\r\n");
    match &request.diagnostics.0 {
        DiagnosticOutcome::Valid(parent) => {
            encoded.extend_from_slice(b"tend-diagnostic-version: 1\r\ntraceparent: ");
            encoded.extend_from_slice(parent.as_bytes());
            encoded.extend_from_slice(b"\r\n");
        }
        DiagnosticOutcome::Dropped(reason) => counters.increment(*reason),
        DiagnosticOutcome::Absent => {},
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
    round_trip_owned(socket_path, request, timeout, None)
}

pub fn round_trip_cancellable(socket_path: &Path, request: &DaemonRequest, cancellation: &super::request_cancellation::RequestCancellation) -> Result<DaemonResponse, BridgeIssue> {
    round_trip_owned(socket_path, request, REQUEST_TIMEOUT, Some(cancellation)).map_err(RoundTripFailure::issue)
}

fn round_trip_owned(socket_path: &Path, request: &DaemonRequest, timeout: Duration, cancellation: Option<&super::request_cancellation::RequestCancellation>) -> Result<DaemonResponse, RoundTripFailure> {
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
        if let Some(cancellation) = cancellation { cancellation.attach(&stream).map_err(|_| RoundTripFailure::Unavailable)?; }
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
        BridgeIssue, DaemonMethod, DaemonRequest, DaemonResponse, MAX_MACHINE_UPLOAD_REQUEST_BYTES,
        MAX_REQUEST_BYTES, MAX_RPC_PATH_BYTES, RoundTripFailure, encode_request, is_view_path,
        parse_response, round_trip_classified, validate_request,
    };

    fn operational(method: DaemonMethod, path: &str, body: Option<&[u8]>) -> DaemonRequest {
        serde_json::from_value(
            serde_json::json!({ "method": method.as_str(), "path": path, "body": body }),
        )
        .expect("operational request")
    }

    #[test]
    fn requests_negotiate_json_and_bounded_objects_without_procedure_specific_encoding() {
        for path in ["/v1/rpc/sessions.transcript", "/v1/rpc/sessions.messages"] {
            let request = operational(DaemonMethod::Post, path, Some(br#"{"id":"session"}"#));
            let encoded = String::from_utf8(encode_request(&request).unwrap()).unwrap();
            assert!(encoded.contains("Accept: application/json, application/x-tend-objects\r\n"));
            assert!(encoded.ends_with("\r\n\r\n{\"id\":\"session\"}"));
        }
    }

    #[test]
    fn diagnostic_carrier_accepts_a_parent_and_discards_invalid_optional_values() {
        let parent = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01";
        let native = |diagnostics: serde_json::Value| {
            serde_json::from_value::<DaemonRequest>(serde_json::json!({
                "method": "POST", "path": "/v1/rpc/tools", "body": [123,125], "diagnostics": diagnostics,
            }))
        };
        let request = native(serde_json::json!({ "schemaVersion": 1, "traceparent": parent }))
            .expect("a valid parent must not refuse the operational request");
        let encoded = String::from_utf8(encode_request(&request).unwrap()).unwrap();
        assert!(encoded.contains(&format!(
            "tend-diagnostic-version: 1\r\ntraceparent: {parent}\r\n"
        )));
        assert!(encoded.ends_with("\r\n\r\n{}"));
        for value in [
            serde_json::Value::Null,
            serde_json::json!([]),
            serde_json::json!({ "schemaVersion": 1, "traceparent": "bad" }),
        ] {
            let request = native(value).expect(
                "invalid optional diagnostics must be consumed without refusing the operation",
            );
            let encoded = String::from_utf8(encode_request(&request).unwrap()).unwrap();
            assert!(!encoded.contains("traceparent"));
            assert!(!encoded.contains("tend-diagnostic-version"));
            assert!(encoded.ends_with("\r\n\r\n{}"));
        }
        assert!(
            serde_json::from_value::<DaemonRequest>(serde_json::json!({
                "method": "GET", "path": "/v1/health", "unexpected": true,
            }))
            .is_err()
        );
    }

    #[test]
    fn diagnostic_carrier_matches_the_shared_protocol_corpus() {
        use super::{DiagnosticDropReason, DiagnosticOutcome};
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Case {
            name: String,
            native_json: String,
            expected: String,
            #[serde(default)]
            native_framing_error: bool,
            #[serde(default)]
            native_only: bool,
        }
        let source = include_str!("../../../../packages/protocol/src/diagnostic-context.test.ts");
        let json = source
            .split_once("JSON.parse(String.raw`\n")
            .expect("shared corpus start")
            .1
            .split_once("\n`)")
            .expect("shared corpus end")
            .0;
        let cases: Vec<Case> = serde_json::from_str(json).expect("shared corpus JSON");
        assert!(
            cases.len() > 40,
            "the shared corpus must not silently disappear"
        );
        for case in cases {
            let json = format!(
                r#"{{"method":"POST","path":"/v1/rpc/tools","body":[123,125],"diagnostics":{}}}"#,
                case.native_json
            );
            let request = serde_json::from_str::<DaemonRequest>(&json);
            if case.native_framing_error {
                // This fails in Tauri's existing JSON parser before semantic command decoding.
                assert!(
                    serde_json::from_str::<serde_json::Value>(&json).is_err(),
                    "{} framing",
                    case.name
                );
                assert!(request.is_err(), "{} direct framing", case.name);
                continue;
            }
            let request = request.unwrap_or_else(|error| panic!("{} refused: {error}", case.name));
            if !case.native_only {
                let value: serde_json::Value = serde_json::from_str(&json).unwrap();
                let predecoded: DaemonRequest = serde_json::from_value(value).unwrap();
                assert_eq!(
                    predecoded.diagnostics, request.diagnostics,
                    "{} predecoded IPC member",
                    case.name
                );
            }
            let outcome = match &request.diagnostics.0 {
                DiagnosticOutcome::Absent => "absent",
                DiagnosticOutcome::Valid(_) => "valid",
                DiagnosticOutcome::Dropped(reason) => match reason {
                    DiagnosticDropReason::Invalid => "invalid",
                    DiagnosticDropReason::UnsupportedVersion => "unsupported-version",
                    DiagnosticDropReason::Oversized => "oversized",
                },
            };
            assert_eq!(outcome, case.expected, "{}", case.name);
            let encoded = String::from_utf8(encode_request(&request).unwrap()).unwrap();
            assert_eq!(
                encoded.contains("traceparent:"),
                outcome == "valid",
                "{} headers",
                case.name
            );
            assert!(encoded.ends_with("\r\n\r\n{}"), "{} body", case.name);
        }
    }

    #[test]
    fn diagnostic_carrier_counts_only_at_validated_encoding_and_saturates() {
        use super::{DiagnosticDropCounters, encode_request_with_counters};
        use std::sync::atomic::Ordering::Relaxed;
        let counters = DiagnosticDropCounters::default();
        let snapshot = || counters.0.each_ref().map(|counter| counter.load(Relaxed));
        let absent = operational(DaemonMethod::Get, "/v1/health", None);
        encode_request_with_counters(&absent, &counters).unwrap();
        assert_eq!(snapshot(), [0, 0, 0]);
        let mut invalid: DaemonRequest =
            serde_json::from_str(r#"{"method":"GET","path":"/v1/health","diagnostics":null}"#)
                .unwrap();
        assert_eq!(snapshot(), [0, 0, 0], "decoding alone is not admission");
        invalid.path = "/unknown".into();
        assert!(encode_request_with_counters(&invalid, &counters).is_err());
        assert_eq!(snapshot(), [0, 0, 0]);
        invalid.path = "/v1/health".into();
        encode_request_with_counters(&invalid, &counters).unwrap();
        assert_eq!(snapshot(), [1, 0, 0]);
        counters.0[0].store(u64::MAX, Relaxed);
        encode_request_with_counters(&invalid, &counters).unwrap();
        assert_eq!(snapshot(), [u64::MAX, 0, 0]);
        for (version, parent) in [("2", "bad".to_owned()), ("2", "x".repeat(257))] {
            let request: DaemonRequest = serde_json::from_str(&format!(r#"{{"method":"GET","path":"/v1/health","diagnostics":{{"schemaVersion":{version},"traceparent":"{parent}"}}}}"#)).unwrap();
            let encoded =
                String::from_utf8(encode_request_with_counters(&request, &counters).unwrap())
                    .unwrap();
            assert!(!encoded.contains("traceparent"));
        }
        assert_eq!(snapshot(), [u64::MAX, 1, 1]);
    }

    #[test]
    fn diagnostic_carrier_keeps_the_existing_tauri_json_boundary() {
        let text = r#"{"method":"GET","path":"/v1/health","diagnostics":{"schemaVersion":2,"schemaVersion":1,"traceparent":"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01"}}"#;
        let direct: DaemonRequest = serde_json::from_str(text).unwrap();
        assert!(matches!(
            direct.diagnostics.0,
            super::DiagnosticOutcome::Dropped(super::DiagnosticDropReason::Invalid)
        ));
        // Tauri materializes Value before commands: it has already collapsed duplicate keys.
        let predecoded: serde_json::Value = serde_json::from_str(text).unwrap();
        let actual_command_input: DaemonRequest = serde_json::from_value(predecoded).unwrap();
        assert!(matches!(
            actual_command_input.diagnostics.0,
            super::DiagnosticOutcome::Valid(_)
        ));
        for member in [
            "null",
            "[]",
            "true",
            "1",
            "\"value\"",
            "{}",
            r#"{"schemaVersion":1,"traceparent":{"nested":[1,2]}}"#,
        ] {
            let text = format!(r#"{{"method":"GET","path":"/v1/health","diagnostics":{member}}}"#);
            let predecoded: serde_json::Value = serde_json::from_str(&text).unwrap();
            let request: DaemonRequest = serde_json::from_value(predecoded).unwrap();
            assert!(matches!(
                request.diagnostics.0,
                super::DiagnosticOutcome::Dropped(super::DiagnosticDropReason::Invalid)
            ));
        }
    }
    const CONTEXT_VIEW_SURFACE_SOURCE: &str = include_str!("../../../../packages/protocol/src/context-view-surface.ts");

    fn typescript_string_constant(name: &str) -> &str {
        let anchor = format!("export const {name} =");
        let rest = CONTEXT_VIEW_SURFACE_SOURCE
            .split_once(&anchor)
            .unwrap_or_else(|| panic!("packages/protocol/src/context-view-surface.ts no longer declares {name}"))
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
            "is_view_path and packages/protocol/src/context-view-surface.ts disagree about the view route",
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
            let request = operational(method, path, body);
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
            let request = operational(method, path, body);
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
        let body = Some(br#"{}"#.as_slice());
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
            let request = operational(DaemonMethod::Post, path, body);
            assert!(
                validate_request(&request).is_err(),
                "expected {path} refused"
            );
        }

        let oversized = operational(
            DaemonMethod::Post,
            &format!("/v1/rpc/{}", "a".repeat(MAX_RPC_PATH_BYTES)),
            body,
        );
        assert!(validate_request(&oversized).is_err());

        let accepted = operational(DaemonMethod::Post, "/v1/rpc/actions.a_context.do-thing", body);
        assert_eq!(validate_request(&accepted), Ok(()));
    }

    #[test]
    fn bridge_bounds_opaque_post_bodies_without_parsing_procedures() {
        let at_limit = operational(
            DaemonMethod::Post,
            "/v1/rpc/sessions.spawn",
            Some(&vec![b'x'; MAX_REQUEST_BYTES]),
        );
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

        let upload_at_limit = operational(
            DaemonMethod::Post,
            "/v1/rpc/machines.upload",
            Some(&vec![b'x'; MAX_MACHINE_UPLOAD_REQUEST_BYTES]),
        );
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
        let request = operational(DaemonMethod::Post, path, Some(body));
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

    #[test]
    fn cancelling_unary_read_closes_socket_before_response_headers() {
        use std::{io::Read, os::unix::net::UnixListener, sync::{Arc, mpsc}, thread, time::Duration};
        let path = std::env::temp_dir().join(format!("tend-cancel-{}.sock", std::process::id()));
        let listener = UnixListener::bind(&path).unwrap();
        let (accepted, wait) = mpsc::channel();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            assert!(stream.read(&mut [0; 4096]).unwrap() > 0);
            accepted.send(()).unwrap();
            assert_eq!(stream.read(&mut [0; 1]).unwrap(), 0);
        });
        let owner = Arc::new(super::super::request_cancellation::RequestCancellation::default());
        let worker_owner = owner.clone(); let worker_path = path.clone();
        let worker = thread::spawn(move || super::round_trip_cancellable(&worker_path, &operational(DaemonMethod::Get, "/v1/health", None), &worker_owner));
        wait.recv_timeout(Duration::from_secs(2)).unwrap(); owner.cancel();
        assert!(worker.join().unwrap().is_err()); server.join().unwrap();
        std::fs::remove_file(path).unwrap();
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
            assert!(stream.read(&mut request).expect("read request") > 0);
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
            &operational(DaemonMethod::Get, "/v1/health", None),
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
            let request = operational(
                DaemonMethod::Post,
                "/v1/rpc/host.reload",
                Some(br#"{"contextId":"workers","invocationId":"reload-1"}"#),
            );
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
