//! Take over, the app's side: attaches to a session's terminal through the daemon's socket. The
//! request is an HTTP/1.1 upgrade to `tend-attach` carrying the app's credential; once the daemon
//! answers `101`, everything it sends is the screen, and the app sends frames, each written whole in
//! one write: `[kind u8][length u32 BE][payload]`, kind 0 keys, 1 a resize (`cols`, `rows` as u16
//! BE), 2 detach.

use std::fmt;
use std::path::Path;

use futures::StreamExt;
use futures::stream::BoxStream;
use tend_wire::next::SessionId;
use tend_world::Bytes;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixStream;
use tokio::net::unix::OwnedWriteHalf;

/// The most keys one frame carries.
pub const MAX_KEYS: usize = 64 * 1024;
/// The largest side a terminal may have.
pub const MAX_SIDE: u16 = 1_000;
const MAX_HEAD: usize = 16 * 1024;
const MAX_REFUSAL: u64 = 16 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AttachFault {
    /// The daemon's socket could not be reached, or the attachment dropped.
    Unreachable(String),
    /// The daemon refused the credential; its words.
    Denied(String),
    /// The daemon holds no pane for the session.
    Gone(SessionId),
    /// Any other refusal: the status and the daemon's words.
    Refused(u16, String),
    /// More keys than one frame carries.
    TooLarge(usize),
    /// A size with a side of zero or past `MAX_SIDE`.
    BadSize(Size),
}

impl fmt::Display for AttachFault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unreachable(why) => write!(f, "the daemon could not be reached: {why}"),
            Self::Denied(why) => write!(f, "the daemon refused the attachment: {why}"),
            Self::Gone(session) => write!(f, "{session} has no terminal to attach to"),
            Self::Refused(status, why) => write!(f, "the daemon answered {status}: {why}"),
            Self::TooLarge(bytes) => write!(f, "{bytes} bytes of keys is more than one frame carries ({MAX_KEYS})"),
            Self::BadSize(size) => write!(f, "a terminal of {} by {} is outside 1 to {MAX_SIDE}", size.cols, size.rows),
        }
    }
}

/// An attached terminal: what it shows until the daemon ends it, and the keys it takes.
pub struct AttachStream {
    pub screen: BoxStream<'static, Bytes>,
    pub keys: Keys,
}

pub struct Keys {
    out: OwnedWriteHalf,
}

fn dropped(error: std::io::Error) -> AttachFault {
    AttachFault::Unreachable(error.to_string())
}

impl Keys {
    async fn frame(&mut self, kind: u8, payload: &[u8]) -> Result<(), AttachFault> {
        let length = u32::try_from(payload.len()).map_err(|_| AttachFault::TooLarge(payload.len()))?;
        let mut frame = Vec::with_capacity(5 + payload.len());
        frame.push(kind);
        frame.extend_from_slice(&length.to_be_bytes());
        frame.extend_from_slice(payload);
        self.out.write_all(&frame).await.map_err(dropped)
    }

    pub async fn send(&mut self, keys: &[u8]) -> Result<(), AttachFault> {
        if keys.len() > MAX_KEYS {
            return Err(AttachFault::TooLarge(keys.len()));
        }
        self.frame(0, keys).await
    }

    pub async fn resize(&mut self, size: Size) -> Result<(), AttachFault> {
        if !(1..=MAX_SIDE).contains(&size.cols) || !(1..=MAX_SIDE).contains(&size.rows) {
            return Err(AttachFault::BadSize(size));
        }
        let [c0, c1] = size.cols.to_be_bytes();
        let [r0, r1] = size.rows.to_be_bytes();
        self.frame(1, &[c0, c1, r0, r1]).await
    }

    /// Leaves the terminal running for its session and ends this attachment.
    pub async fn detach(mut self) -> Result<(), AttachFault> {
        self.frame(2, &[]).await?;
        self.out.shutdown().await.map_err(dropped)
    }
}

fn status_of(head: &[u8]) -> Option<u16> {
    let line = head.split(|b| *b == b'\n').next()?;
    let mut words = std::str::from_utf8(line).ok()?.split_whitespace();
    words.next().filter(|version| version.starts_with("HTTP/1."))?;
    words.next()?.parse().ok()
}

/// Attaches to `session`'s terminal on the daemon at `socket`, as the app (`credential`).
pub async fn attach(socket: &Path, credential: &str, session: &SessionId) -> Result<AttachStream, AttachFault> {
    if credential.is_empty() || !credential.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(AttachFault::Denied("the credential cannot ride in a header".into()));
    }
    let body = serde_json::json!({ "session": session.as_str() }).to_string();
    let request = format!(
        "POST /v1/sessions/attach HTTP/1.1\r\nhost: tend.local\r\nauthorization: Bearer {credential}\r\nconnection: Upgrade\r\nupgrade: tend-attach\r\ncontent-type: application/json\r\ncontent-length: {}\r\n\r\n{body}",
        body.len()
    );
    let mut stream = UnixStream::connect(socket).await.map_err(dropped)?;
    stream.write_all(request.as_bytes()).await.map_err(dropped)?;

    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if head.len() >= MAX_HEAD || stream.read(&mut byte).await.map_err(dropped)? == 0 {
            return Err(AttachFault::Unreachable("the daemon ended the attachment before answering it".into()));
        }
        head.push(byte[0]);
    }
    let status = status_of(&head).ok_or_else(|| AttachFault::Unreachable("the daemon's answer is not HTTP".into()))?;
    if status != 101 {
        let mut words = String::new();
        // The words are best effort: a refusal is the status even when its body cannot be read.
        let _ = (&mut stream).take(MAX_REFUSAL).read_to_string(&mut words).await;
        let words = words.trim().to_owned();
        return Err(match status {
            400 | 401 | 403 => AttachFault::Denied(words),
            404 => AttachFault::Gone(session.clone()),
            other => AttachFault::Refused(other, words),
        });
    }
    let (read, out) = stream.into_split();
    let screen = futures::stream::unfold(read, |mut read| async move {
        let mut chunk = vec![0u8; 8 * 1024];
        match read.read(&mut chunk).await {
            Ok(0) | Err(_) => None,
            Ok(n) => {
                chunk.truncate(n);
                Some((Bytes::from(chunk), read))
            }
        }
    })
    .boxed();
    Ok(AttachStream { screen, keys: Keys { out } })
}
