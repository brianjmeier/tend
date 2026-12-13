pub const HEADER_TERMINATOR: &[u8] = b"\r\n\r\n";

pub fn header_end(bytes: &[u8]) -> Option<usize> {
    bytes
        .windows(HEADER_TERMINATOR.len())
        .position(|window| window == HEADER_TERMINATOR)
        .map(|index| index + HEADER_TERMINATOR.len())
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ResponseHead {
    pub status: u16,
    pub content_type: Option<String>,
    pub content_length: Option<u64>,
    pub transfer_encoding: Option<String>,
    pub body_start: usize,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct MalformedHead;

pub fn parse_response_head(bytes: &[u8]) -> Result<ResponseHead, MalformedHead> {
    let body_start = header_end(bytes).ok_or(MalformedHead)?;
    let head = std::str::from_utf8(&bytes[..body_start]).map_err(|_| MalformedHead)?;
    let mut lines = head.split("\r\n");
    let mut status_line = lines.next().ok_or(MalformedHead)?.split_whitespace();
    if !status_line.next().is_some_and(|version| version.starts_with("HTTP/")) {
        return Err(MalformedHead);
    }
    let status = status_line
        .next()
        .and_then(|value| value.parse::<u16>().ok())
        .filter(|status| (100..=599).contains(status))
        .ok_or(MalformedHead)?;
    let mut content_type = None;
    let mut content_length = None;
    let mut transfer_encoding = None;
    for line in lines.filter(|line| !line.is_empty()) {
        let (name, value) = line.split_once(':').ok_or(MalformedHead)?;
        let value = value.trim();
        if name.eq_ignore_ascii_case("content-type") {
            if content_type.replace(value.to_owned()).is_some() {
                return Err(MalformedHead);
            }
        } else if name.eq_ignore_ascii_case("content-length") {
            let length = value.parse::<u64>().map_err(|_| MalformedHead)?;
            if content_length.replace(length).is_some() {
                return Err(MalformedHead);
            }
        } else if name.eq_ignore_ascii_case("transfer-encoding")
            && transfer_encoding.replace(value.to_owned()).is_some()
        {
            return Err(MalformedHead);
        }
    }
    Ok(ResponseHead { status, content_type, content_length, transfer_encoding, body_start })
}

#[cfg(test)]
#[allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::*;

    #[test]
    fn a_head_is_read_once_with_its_three_framing_headers() {
        let head = parse_response_head(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\ncontent-length: 2\r\n\r\n{}")
            .expect("well-formed head");
        assert_eq!(head.status, 200);
        assert_eq!(head.content_type.as_deref(), Some("application/json"));
        assert_eq!(head.content_length, Some(2));
        assert_eq!(head.transfer_encoding, None);
        assert_eq!(head.body_start, 70);
    }

    #[test]
    fn nonsense_is_refused_not_shrugged_at() {
        for bytes in [
            b"HTTP/1.1 999 Nope\r\n\r\n".as_slice(),
            b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Length: 2\r\n\r\n",
            b"HTTP/1.1 200 OK\r\nContent-Length: x\r\n\r\n",
            b"HTTP/1.1 200 OK\r\nno colon here\r\n\r\n",
            b"NOPE/1.1 200 OK\r\n\r\n",
            b"HTTP/1.1 200 OK\r\nContent-Type: a\r\nContent-Type: b\r\n\r\n",
            b"HTTP/1.1 200 OK\r\n",
        ] {
            assert_eq!(parse_response_head(bytes), Err(MalformedHead), "{}", String::from_utf8_lossy(bytes));
        }
    }
}
