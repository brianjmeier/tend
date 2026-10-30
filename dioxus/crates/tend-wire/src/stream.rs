use std::fmt;
use std::io::Read;
use std::marker::PhantomData;

use base64::Engine;
use serde::Deserialize;
use serde::de::DeserializeOwned;

pub const PROTOCOL_VERSION: u64 = 1;

crate::ids! {
    @grammar is_build, "1 to 64 letters, digits, '.', '_', '+' or '-', starting with a letter or digit";
    /// The build a daemon runs, as its health answer and its stream's `hello` name it. The daemon's
    /// own and every one read from a daemon parse by this one rule, the TS wire's `isBuildIdentity`,
    /// so no daemon runs a build its supervisor, stager or app cannot read.
    BuildId,
}

const fn is_build(text: &str) -> bool {
    let bytes = text.as_bytes();
    let mut passing = !bytes.is_empty() && bytes.len() <= 64 && bytes[0].is_ascii_alphanumeric();
    let mut at = 1;
    while passing && at < bytes.len() {
        passing = bytes[at].is_ascii_alphanumeric() || matches!(bytes[at], b'.' | b'_' | b'+' | b'-');
        at += 1;
    }
    passing
}

pub const OBJECT_VERSION: u64 = 1;
pub const BLOCK_BYTES: usize = 64 * 1024;
pub const RECORD_MAX_BYTES: usize = 128 * 1024;
pub const CHAT_MAX_BYTES: usize = 512 * 1024;
pub const BOARD_MAX_BYTES: usize = 32 * 1024 * 1024;

#[derive(Debug)]
pub enum WireError {
    Json(serde_json::Error),
    Protocol(u64),
    OtherStream,
    Sequence { expected: u64, got: u64 },
    TooLarge,
    Framing(String),
    Failure { code: String, message: String },
}

impl fmt::Display for WireError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Json(error) => write!(f, "malformed line: {error}"),
            Self::Protocol(version) => write!(f, "protocol {version} is not this client's"),
            Self::OtherStream => write!(f, "the line names another stream"),
            Self::Sequence { expected, got } => write!(f, "sequence {got} arrived where {expected} was due"),
            Self::TooLarge => write!(f, "stream object exceeded its byte limit"),
            Self::Framing(detail) => write!(f, "malformed transfer: {detail}"),
            Self::Failure { code, message } => write!(f, "daemon refused the object ({code}): {message}"),
        }
    }
}

impl std::error::Error for WireError {}

impl From<serde_json::Error> for WireError {
    fn from(error: serde_json::Error) -> Self {
        Self::Json(error)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Probe {
    stream_object_version: Option<u64>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Frame {
    Begin {
        #[serde(rename = "transferId")]
        transfer_id: String,
        #[serde(rename = "decodedBytes")]
        decoded_bytes: usize,
        blocks: usize,
    },
    Block {
        #[serde(rename = "transferId")]
        transfer_id: String,
        index: usize,
        #[serde(rename = "rawBytes")]
        raw_bytes: usize,
        encoding: String,
        data: String,
    },
    End {
        #[serde(rename = "transferId")]
        transfer_id: String,
        #[serde(rename = "decodedBytes")]
        decoded_bytes: usize,
        blocks: usize,
    },
    Failure {
        code: String,
        message: String,
    },
}

struct Transfer {
    id: String,
    decoded_bytes: usize,
    blocks: usize,
    bytes: Vec<u8>,
    next: usize,
}

pub struct ObjectLines {
    max_bytes: usize,
    transfer: Option<Transfer>,
}

impl ObjectLines {
    pub fn new(max_bytes: usize) -> Self {
        Self { max_bytes, transfer: None }
    }

    pub fn line(&mut self, line: &[u8]) -> Result<Option<Vec<u8>>, WireError> {
        if line.len() >= RECORD_MAX_BYTES {
            return Err(WireError::TooLarge);
        }
        let line = line.trim_ascii();
        if line.is_empty() {
            return Ok(None);
        }
        let probe: Probe = serde_json::from_slice(line)?;
        let Some(version) = probe.stream_object_version else {
            if line.len() > self.max_bytes {
                return Err(WireError::TooLarge);
            }
            if self.transfer.is_some() {
                return Err(WireError::Framing("a plain line arrived inside a transfer".into()));
            }
            return Ok(Some(line.to_vec()));
        };
        if version != OBJECT_VERSION {
            return Err(WireError::Framing(format!("object version {version}")));
        }
        match serde_json::from_slice(line)? {
            Frame::Failure { code, message } => {
                self.transfer = None;
                Err(WireError::Failure { code, message })
            }
            Frame::Begin { transfer_id, decoded_bytes, blocks } => self.begin(transfer_id, decoded_bytes, blocks),
            Frame::Block { transfer_id, index, raw_bytes, encoding, data } => self.block(&transfer_id, index, raw_bytes, &encoding, &data),
            Frame::End { transfer_id, decoded_bytes, blocks } => self.end(&transfer_id, decoded_bytes, blocks),
        }
    }

    fn begin(&mut self, id: String, decoded_bytes: usize, blocks: usize) -> Result<Option<Vec<u8>>, WireError> {
        if self.transfer.is_some() {
            return Err(WireError::Framing("a transfer began inside another".into()));
        }
        if decoded_bytes == 0 || blocks != decoded_bytes.div_ceil(BLOCK_BYTES) {
            return Err(WireError::Framing(format!("{blocks} blocks cannot carry {decoded_bytes} bytes")));
        }
        if decoded_bytes > self.max_bytes {
            return Err(WireError::TooLarge);
        }
        self.transfer = Some(Transfer { id, decoded_bytes, blocks, bytes: Vec::with_capacity(decoded_bytes), next: 0 });
        Ok(None)
    }

    fn block(&mut self, id: &str, index: usize, raw_bytes: usize, encoding: &str, data: &str) -> Result<Option<Vec<u8>>, WireError> {
        let transfer = self.open(id)?;
        if index != transfer.next || index >= transfer.blocks {
            return Err(WireError::Framing(format!("block {index} arrived where {} was due", transfer.next)));
        }
        let due = BLOCK_BYTES.min(transfer.decoded_bytes - transfer.bytes.len());
        if raw_bytes != due {
            return Err(WireError::Framing(format!("block {index} declared {raw_bytes} bytes where {due} were due")));
        }
        let encoded = base64::engine::general_purpose::STANDARD.decode(data).map_err(|error| WireError::Framing(error.to_string()))?;
        let raw = match encoding {
            "identity" => encoded,
            "gzip" => {
                let mut raw = Vec::with_capacity(raw_bytes);
                flate2::read::GzDecoder::new(encoded.as_slice())
                    .take(raw_bytes as u64 + 1)
                    .read_to_end(&mut raw)
                    .map_err(|error| WireError::Framing(error.to_string()))?;
                raw
            }
            other => return Err(WireError::Framing(format!("unsupported encoding {other}"))),
        };
        if raw.len() != raw_bytes {
            return Err(WireError::Framing(format!("block {index} decoded to {} bytes, not {raw_bytes}", raw.len())));
        }
        transfer.bytes.extend_from_slice(&raw);
        transfer.next += 1;
        Ok(None)
    }

    fn end(&mut self, id: &str, decoded_bytes: usize, blocks: usize) -> Result<Option<Vec<u8>>, WireError> {
        let transfer = self.open(id)?;
        if blocks != transfer.blocks || transfer.next != blocks || decoded_bytes != transfer.decoded_bytes || transfer.bytes.len() != decoded_bytes {
            return Err(WireError::Framing("the transfer ended short".into()));
        }
        Ok(self.transfer.take().map(|transfer| transfer.bytes))
    }

    fn open(&mut self, id: &str) -> Result<&mut Transfer, WireError> {
        match &mut self.transfer {
            Some(transfer) if transfer.id == id => Ok(transfer),
            _ => Err(WireError::Framing(format!("no open transfer {id}"))),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Head {
    protocol_version: u64,
    daemon_instance_id: String,
    stream_id: String,
    sequence: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StreamIdentity {
    pub daemon_instance_id: String,
    pub stream_id: String,
}

pub struct StreamReader<E> {
    objects: ObjectLines,
    identity: Option<StreamIdentity>,
    sequence: u64,
    event: PhantomData<E>,
}

impl<E: DeserializeOwned> StreamReader<E> {
    pub fn new(max_object_bytes: usize) -> Self {
        Self { objects: ObjectLines::new(max_object_bytes), identity: None, sequence: 0, event: PhantomData }
    }

    pub fn identity(&self) -> Option<&StreamIdentity> {
        self.identity.as_ref()
    }

    pub fn line(&mut self, line: &[u8]) -> Result<Option<E>, WireError> {
        let Some(object) = self.objects.line(line)? else {
            return Ok(None);
        };
        let head: Head = serde_json::from_slice(&object)?;
        if head.protocol_version != PROTOCOL_VERSION {
            return Err(WireError::Protocol(head.protocol_version));
        }
        let identity = StreamIdentity { daemon_instance_id: head.daemon_instance_id, stream_id: head.stream_id };
        match &self.identity {
            None => self.identity = Some(identity),
            Some(known) if *known != identity => return Err(WireError::OtherStream),
            Some(_) => {}
        }
        if head.sequence != self.sequence {
            return Err(WireError::Sequence { expected: self.sequence, got: head.sequence });
        }
        self.sequence += 1;
        Ok(Some(serde_json::from_slice(&object)?))
    }
}
