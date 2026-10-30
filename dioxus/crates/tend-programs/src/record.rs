//! The scenarios every program port records from a run of the real program. A recording keeps both
//! directions of the program's traffic in order, and beside them the events the port's translation
//! should read from it and the transcript D5's assembler should make of those events, all redacted as
//! they are kept, stamped with the program, its version, the scenario, the date and a checksum, so one
//! edited by hand fails to load. A replay reads the program's side back through the port's own
//! translation. A run takes the traffic from a `Tap` on the processes its port starts its program
//! with.

use std::io;
use std::path::Path;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, ready};

use futures::{FutureExt, TryFutureExt};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tend_wire::r#gen::types::ConversationTranscriptRow;
use tend_world::{AsyncRead, AsyncWrite, BoxFuture, Bytes, Command, Files, Group, GroupId, Output, Piped, Processes, SpawnFault};

use crate::{At, Program, ProgramEvent, ProgramName, lock};

/// The scenarios every program port records, the same for every port.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Scenario {
    ApprovalAllow,
    ApprovalDeny,
    Compaction,
    Fork,
    Resume,
    Steer,
    StopMidTurn,
    Subagent,
    Question,
    AuthFailure,
    /// The program's tool list changes mid-conversation: a program that lists its tools again does
    /// so, and one that never does is relaunched on the same route and conversation once its turn
    /// ends.
    ToolsChanged,
}

impl Scenario {
    pub const ALL: [Scenario; 11] = [
        Scenario::ApprovalAllow,
        Scenario::ApprovalDeny,
        Scenario::Compaction,
        Scenario::Fork,
        Scenario::Resume,
        Scenario::Steer,
        Scenario::StopMidTurn,
        Scenario::Subagent,
        Scenario::Question,
        Scenario::AuthFailure,
        Scenario::ToolsChanged,
    ];
}

/// One message between a port and its program.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Traffic {
    /// From the port to the program.
    Sent(String),
    /// From the program to the port.
    Received(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Recording {
    pub program: ProgramName,
    pub version: String,
    pub scenario: Scenario,
    pub recorded: At,
    pub traffic: Vec<Traffic>,
    /// What the port's translation reads from the program's side, in order; P1-P4's replay compares with it.
    pub events: Vec<ProgramEvent>,
    /// The rows D5's assembler makes of `events`; D5's replay compares with it.
    pub transcript: Vec<ConversationTranscriptRow>,
    /// `sha256:` and the hex digest of everything above, as JSON.
    pub checksum: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FixtureFault {
    Malformed(String),
    /// What it holds is not what was recorded.
    Edited {
        says: String,
        holds: String,
    },
}

#[derive(Serialize)]
struct Summed<'a> {
    program: &'a ProgramName,
    version: &'a str,
    scenario: Scenario,
    recorded: &'a At,
    traffic: &'a [Traffic],
    events: &'a [ProgramEvent],
    transcript: &'a [ConversationTranscriptRow],
}

fn checksum(summed: &Summed<'_>) -> String {
    let json = serde_json::to_vec(summed).unwrap_or_default();
    let hex: String = Sha256::digest(json).iter().map(|byte| format!("{byte:02x}")).collect();
    format!("sha256:{hex}")
}

impl Recording {
    pub fn parse(bytes: &[u8]) -> Result<Recording, FixtureFault> {
        let recording: Recording = serde_json::from_slice(bytes).map_err(|error| FixtureFault::Malformed(error.to_string()))?;
        let holds = checksum(&recording.summed());
        if holds == recording.checksum { Ok(recording) } else { Err(FixtureFault::Edited { says: recording.checksum, holds }) }
    }

    /// What the program sent the port, in order.
    pub fn received(&self) -> impl Iterator<Item = &str> {
        self.traffic.iter().filter_map(|traffic| match traffic {
            Traffic::Received(message) => Some(message.as_str()),
            Traffic::Sent(_) => None,
        })
    }

    fn summed(&self) -> Summed<'_> {
        Summed {
            program: &self.program,
            version: &self.version,
            scenario: self.scenario,
            recorded: &self.recorded,
            traffic: &self.traffic,
            events: &self.events,
            transcript: &self.transcript,
        }
    }
}

/// What a recording holds in place of a secret.
pub const REDACTED: &str = "[redacted]";

/// Keeps one scenario's traffic as a run of the real program carries it, redacting every secret the
/// run names wherever it appears, in both directions, as it is kept.
pub struct Recorder {
    program: ProgramName,
    version: String,
    scenario: Scenario,
    secrets: Vec<String>,
    traffic: Vec<Traffic>,
    events: Vec<ProgramEvent>,
    transcript: Vec<ConversationTranscriptRow>,
}

impl Recorder {
    /// `secrets`: what the recording must not hold, such as the account, a token or the home folder.
    pub fn new(program: ProgramName, version: impl Into<String>, scenario: Scenario, mut secrets: Vec<String>) -> Recorder {
        secrets.retain(|secret| !secret.is_empty());
        secrets.sort_by_key(|secret| std::cmp::Reverse(secret.len()));
        Recorder { program, version: version.into(), scenario, secrets, traffic: Vec::new(), events: Vec::new(), transcript: Vec::new() }
    }

    pub fn keep(&mut self, traffic: Traffic) {
        let kept = match traffic {
            Traffic::Sent(message) => Traffic::Sent(self.redact(message)),
            Traffic::Received(message) => Traffic::Received(self.redact(message)),
        };
        self.traffic.push(kept);
    }

    /// What the run's events and transcript showed, kept as the scenario's expectation, redacted like
    /// its traffic. Fails only when a secret is a name the shapes need, so they no longer read back.
    pub fn expect(&mut self, events: Vec<ProgramEvent>, transcript: Vec<ConversationTranscriptRow>) -> serde_json::Result<()> {
        self.events = self.redacted(events)?;
        self.transcript = self.redacted(transcript)?;
        Ok(())
    }

    fn redact(&self, text: String) -> String {
        self.secrets.iter().fold(text, |text, secret| text.replace(secret.as_str(), REDACTED))
    }

    fn redacted<T: Serialize + DeserializeOwned>(&self, kept: T) -> serde_json::Result<T> {
        let mut value = serde_json::to_value(kept)?;
        self.redact_strings(&mut value);
        serde_json::from_value(value)
    }

    fn redact_strings(&self, value: &mut Value) {
        match value {
            Value::String(text) => *text = self.redact(std::mem::take(text)),
            Value::Array(items) => items.iter_mut().for_each(|item| self.redact_strings(item)),
            Value::Object(fields) => {
                *fields = std::mem::take(fields)
                    .into_iter()
                    .map(|(key, mut field)| {
                        self.redact_strings(&mut field);
                        (self.redact(key), field)
                    })
                    .collect();
            }
            _ => {}
        }
    }

    /// Everything kept so far, as a recording made at `at`.
    pub fn recording(&self, at: At) -> Recording {
        let mut recording = Recording {
            program: self.program.clone(),
            version: self.version.clone(),
            scenario: self.scenario,
            recorded: at,
            traffic: self.traffic.clone(),
            events: self.events.clone(),
            transcript: self.transcript.clone(),
            checksum: String::new(),
        };
        recording.checksum = checksum(&recording.summed());
        recording
    }

    pub async fn write(&self, files: &dyn Files, to: &Path, at: At) -> io::Result<()> {
        let bytes = serde_json::to_vec_pretty(&self.recording(at)).map_err(io::Error::other)?;
        files.write_atomic(to, Bytes::from(bytes)).await
    }
}

/// What one program does differently from the others in a scenario, and why that is accepted.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Difference {
    program: ProgramName,
    scenario: Scenario,
    what: &'static str,
    why: &'static str,
}

impl Difference {
    /// Refuses a difference that does not say what differs and why.
    pub fn new(program: ProgramName, scenario: Scenario, what: &'static str, why: &'static str) -> Difference {
        assert!(!what.is_empty() && !why.is_empty(), "a difference says what differs and why it is accepted");
        Difference { program, scenario, what, why }
    }

    pub fn program(&self) -> &ProgramName {
        &self.program
    }

    pub fn scenario(&self) -> Scenario {
        self.scenario
    }

    pub fn what(&self) -> &'static str {
        self.what
    }

    pub fn why(&self) -> &'static str {
        self.why
    }
}

/// The events `p`'s translation reads from what its program sent in `recording`, in order.
pub fn replay(p: &dyn Program, recording: &Recording) -> Vec<ProgramEvent> {
    recording.received().flat_map(|message| p.translate(message)).collect()
}

/// The processes a run of the real program hands the port it records: the ones it wraps, keeping
/// each line a program started with pipes is sent and prints, as every port speaks to its program
/// over `pipe`. Everything else passes through.
pub struct Tap {
    processes: Arc<dyn Processes>,
    traffic: Arc<Mutex<Vec<Traffic>>>,
}

impl Tap {
    pub fn new(processes: Arc<dyn Processes>) -> Tap {
        Tap { processes, traffic: Arc::default() }
    }

    /// Every line kept so far, in the order each passed, for a `Recorder` to keep.
    pub fn traffic(&self) -> Vec<Traffic> {
        lock(&self.traffic).clone()
    }
}

impl Processes for Tap {
    fn run(&self, cmd: Command) -> BoxFuture<'_, Output> {
        self.processes.run(cmd)
    }

    fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>> {
        self.processes.group(cmd)
    }

    fn pipe(&self, cmd: Command) -> BoxFuture<'_, Result<Piped, SpawnFault>> {
        let tapped = |piped: Piped| Piped {
            group: piped.group,
            input: Box::new(Tapped { pipe: piped.input, lines: Lines::new(&self.traffic, Traffic::Sent) }),
            output: Box::new(Tapped { pipe: piped.output, lines: Lines::new(&self.traffic, Traffic::Received) }),
        };
        self.processes.pipe(cmd).map_ok(tapped).boxed()
    }

    fn kill(&self, group: &GroupId) -> bool {
        self.processes.kill(group)
    }
}

/// One direction of a piped program's traffic, kept a line at a time.
struct Lines {
    traffic: Arc<Mutex<Vec<Traffic>>>,
    kind: fn(String) -> Traffic,
    partial: Vec<u8>,
}

impl Lines {
    fn new(traffic: &Arc<Mutex<Vec<Traffic>>>, kind: fn(String) -> Traffic) -> Lines {
        Lines { traffic: traffic.clone(), kind, partial: Vec::new() }
    }

    fn pass(&mut self, bytes: &[u8]) {
        for piece in bytes.split_inclusive(|byte| *byte == b'\n') {
            self.partial.extend_from_slice(piece);
            if self.partial.pop_if(|byte| *byte == b'\n').is_some() {
                self.end();
            }
        }
    }

    /// Keeps what passed since the last line as one, unless nothing did.
    fn end(&mut self) {
        if !self.partial.is_empty() {
            lock(&self.traffic).push((self.kind)(String::from_utf8_lossy(&self.partial).into_owned()));
            self.partial.clear();
        }
    }
}

/// One end of a piped program, keeping the lines that pass through it.
struct Tapped<T> {
    pipe: T,
    lines: Lines,
}

impl<T: AsyncWrite + Unpin> AsyncWrite for Tapped<T> {
    fn poll_write(self: Pin<&mut Self>, cx: &mut Context<'_>, buf: &[u8]) -> Poll<io::Result<usize>> {
        let this = self.get_mut();
        let written = ready!(Pin::new(&mut this.pipe).poll_write(cx, buf))?;
        this.lines.pass(&buf[..written]);
        Poll::Ready(Ok(written))
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.get_mut().pipe).poll_flush(cx)
    }

    fn poll_close(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        let this = self.get_mut();
        this.lines.end();
        Pin::new(&mut this.pipe).poll_close(cx)
    }
}

impl<T: AsyncRead + Unpin> AsyncRead for Tapped<T> {
    fn poll_read(self: Pin<&mut Self>, cx: &mut Context<'_>, buf: &mut [u8]) -> Poll<io::Result<usize>> {
        let this = self.get_mut();
        let read = ready!(Pin::new(&mut this.pipe).poll_read(cx, buf))?;
        this.lines.pass(&buf[..read]);
        if read == 0 && !buf.is_empty() {
            this.lines.end();
        }
        Poll::Ready(Ok(read))
    }
}
