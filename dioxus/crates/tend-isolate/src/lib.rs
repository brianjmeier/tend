//! The isolate: an agent's code runs in a Bun child as its session, under size, call and time
//! limits. Every call the child makes, a tool call or a workflow's `agent()`, comes back through
//! `IsolateApi`, which the caller binds to the session's own admit, gate and call, so the code is
//! judged like the session's own calls. The child's shim (`shim.js`, F10) is the only Tend JS.

use std::path::PathBuf;
use std::pin::pin;
use std::sync::Arc;
use std::time::Duration;

use futures::future::{self, BoxFuture};
use futures::io::BufReader;
use futures::stream::{self, FuturesUnordered, Stream};
use futures::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWriteExt, FutureExt, StreamExt};
use serde::Deserialize;
use serde_json::{Value, json};
use tend_sdk::world::{Command, Piped};
use tend_sdk::{Answer, Brief, Refusal, RefusalKind, ScarfId, SessionId, SessionLookup, ToolId, World};

/// The most a source may hold.
pub const SOURCE_BYTES: usize = 256 * 1024;
/// The longest line the child may say.
pub const LINE_BYTES: usize = 64 * 1024;
/// The most calls, tool calls and `agent()` steps together, one run may make.
pub const CALLS: usize = 128;
/// How long the child may stay silent while no call of its waits on an answer.
pub const QUIET: Duration = Duration::from_secs(300);
/// The processor time the kernel lets the child use, so a busy child ends even with no daemon.
pub const CPU_SECONDS: u32 = 300;
/// The address space, in KiB, the child may hold, set before it is handed to the sandbox. On Linux
/// the kernel enforces it; macOS keeps no address-space rlimit for the child, so there Seatbelt's
/// isolation is the boundary and this cap is best-effort.
pub const MEMORY_KIB: u32 = 1024 * 1024;

const SHIM: &str = include_str!("shim.js");

/// The OS sandbox the child runs inside: no network, no file beyond its own program and its two
/// pipes, no child processes. Seatbelt on macOS, bubblewrap with seccomp on Linux. The sandbox, not
/// the JS realm, is the boundary: code that escapes the realm still reaches nothing but
/// [`IsolateApi`]. R2 picks it for the machine, resolving bubblewrap's paths from the flake beside
/// bun.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Confine {
    Seatbelt,
    Bwrap {
        /// The `bwrap` program.
        bwrap: PathBuf,
        /// Every path of bun's runtime closure (its libraries), each bound read-only.
        closure: Vec<PathBuf>,
        /// The compiled seccomp program that refuses a new process (`fork`, `vfork`, a `clone`
        /// that is no thread).
        seccomp: PathBuf,
    },
}

impl Confine {
    /// The shell's redirections after `exec "$@"`: bubblewrap reads its seccomp program on fd 3.
    fn redirect(&self) -> String {
        match self {
            Confine::Seatbelt => String::new(),
            Confine::Bwrap { seccomp, .. } => format!(" 3<{}", quoted(&seccomp.to_string_lossy())),
        }
    }

    /// The words that, placed before `bun`, run it confined.
    fn wrap(&self, bun: &str) -> Vec<String> {
        match self {
            Confine::Seatbelt => vec!["/usr/bin/sandbox-exec".to_owned(), "-p".to_owned(), seatbelt(bun)],
            Confine::Bwrap { bwrap, closure, .. } => {
                let mut words = vec![bwrap.to_string_lossy().into_owned()];
                words.extend(["--unshare-all", "--new-session", "--die-with-parent", "--cap-drop", "ALL"].map(str::to_owned));
                for path in std::iter::once(bun.to_owned()).chain(closure.iter().map(|path| path.to_string_lossy().into_owned())) {
                    words.extend(["--ro-bind".to_owned(), path.clone(), path]);
                }
                words.extend(["--seccomp", "3"].map(str::to_owned));
                words
            }
        }
    }
}

/// `text` as one single-quoted shell word.
fn quoted(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// A Seatbelt profile that denies everything, then lets the child only map and run `bun`, read the
/// filesystem root's own node, and read the kernel's values. No other file, no network, no process
/// but `bun`: a run that escapes the realm and reaches the host's `process` still gets `EPERM` on
/// every file, spawn and socket.
fn seatbelt(bun: &str) -> String {
    format!(
        "(version 1)(deny default)(allow process-exec* (literal {bun:?}))(allow file-map-executable)(allow file-read-data (literal \"/\"))(allow sysctl-read)"
    )
}

/// The body of an `async function`, in strict JavaScript, at most `SOURCE_BYTES` long.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Source(String);

impl Source {
    /// # Errors
    ///
    /// `Invalid` when `text` is longer than `SOURCE_BYTES`.
    pub fn new(text: impl Into<String>) -> Result<Source, Refusal> {
        let text = text.into();
        match text.len() <= SOURCE_BYTES {
            true => Ok(Source(text)),
            false => Err(Refusal {
                kind: RefusalKind::Invalid,
                why: format!("a source holds at most {} KiB; this one holds {} bytes", SOURCE_BYTES / 1024, text.len()),
            }),
        }
    }
}

/// An `agent()` call's place in its run: the first the child makes is step 1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct StepId(pub u32);

/// How the child reaches Tend; it reports through this and nothing else.
pub trait IsolateApi: Send + Sync {
    fn call(&self, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer>;
    fn agent(&self, step: StepId, scarf: ScarfId, brief: Brief) -> BoxFuture<'_, Answer>;
    fn phase(&self, name: &str);
}

/// How a run ended.
#[derive(Debug, Clone, PartialEq)]
pub enum IsolateAnswer {
    /// The code returned this value.
    Returned(Value),
    /// The code threw; the words are its message.
    Threw(String),
    /// The run passed a limit and was stopped.
    Cut(String),
    /// The child ended, or said what Tend cannot read, before it answered.
    Crashed(String),
    /// The run never started.
    Refused(Refusal),
}

/// What the child says, one line each.
#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
enum Said {
    Call { id: u64, tool: String, input: Value },
    Agent { id: u64, scarf: String, brief: String },
    Phase { name: String },
    Done { ok: bool, value: Option<Value>, message: Option<String> },
}

struct TooLong;

/// The lines `output` says, each without its newline, until it closes; a line longer than
/// `LINE_BYTES` is `TooLong`, read no further than that.
fn lines(output: impl AsyncRead + Unpin) -> impl Stream<Item = Result<Vec<u8>, TooLong>> {
    stream::unfold(Some(BufReader::new(output)), |reader| async move {
        let mut reader = reader?;
        let mut line = Vec::new();
        match (&mut reader).take(LINE_BYTES as u64 + 1).read_until(b'\n', &mut line).await {
            Ok(_) if line.last() == Some(&b'\n') => {
                line.pop();
                Some((Ok(line), Some(reader)))
            }
            Ok(_) if line.len() > LINE_BYTES => Some((Err(TooLong), None)),
            _ => None,
        }
    })
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

pub struct Isolate {
    world: World,
    bun: PathBuf,
    confine: Confine,
    sessions: Arc<dyn SessionLookup>,
}

impl Isolate {
    pub fn new(w: World, bun: PathBuf, confine: Confine, sessions: Arc<dyn SessionLookup>) -> Isolate {
        Isolate { world: w, bun, confine, sessions }
    }

    /// Runs `src` as the session `s`, every call it makes going through `api`. Dropping the run
    /// ends the child, as every way the run ends does.
    pub async fn run(&self, s: &SessionId, src: Source, api: Arc<dyn IsolateApi>) -> IsolateAnswer {
        if self.sessions.get(s).is_none() {
            return IsolateAnswer::Refused(Refusal { kind: RefusalKind::Gone, why: format!("the session {s} is not on the roster, so its code does not run") });
        }
        let bun = self.bun.to_string_lossy().into_owned();
        let script = format!("ulimit -t {CPU_SECONDS}; ulimit -v {MEMORY_KIB} 2>/dev/null; exec \"$@\"{}", self.confine.redirect());
        let mut argv = vec!["-c".to_owned(), script, "isolate".to_owned()];
        argv.extend(self.confine.wrap(&bun));
        argv.extend([bun, "-e".to_owned(), SHIM.to_owned()]);
        let cmd = Command::new("/bin/sh", "/").args(argv);
        let Piped { group: _child, mut input, output } = match self.world.processes.pipe(cmd).await {
            Ok(piped) => piped,
            Err(fault) => return IsolateAnswer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("Bun could not start: {fault:?}") }),
        };
        let start = format!("{}\n", json!({ "source": src.0 }));
        if input.write_all(start.as_bytes()).await.is_err() {
            return IsolateAnswer::Crashed("the run's channel closed before it started".to_owned());
        }
        let mut lines = pin!(lines(output));
        let mut calls = FuturesUnordered::new();
        let (mut made, mut steps) = (0, 0);
        let mut heard = self.world.clock.now();
        loop {
            let quiet = match calls.is_empty() {
                true => self.world.timers.sleep_until(heard + QUIET),
                false => future::pending().boxed(),
            };
            tokio::select! {
                line = lines.next() => {
                    heard = self.world.clock.now();
                    let said = match line {
                        None => return IsolateAnswer::Crashed("the run stopped before it answered".to_owned()),
                        Some(Err(TooLong)) => return IsolateAnswer::Cut(format!("the run said a line longer than {} KiB", LINE_BYTES / 1024)),
                        Some(Ok(line)) => serde_json::from_slice::<Said>(&line),
                    };
                    let (id, answer): (u64, BoxFuture<'static, Answer>) = match said {
                        Err(_) => return IsolateAnswer::Crashed("the run said something Tend cannot read".to_owned()),
                        Ok(Said::Done { ok: true, value, .. }) => return IsolateAnswer::Returned(value.unwrap_or(Value::Null)),
                        Ok(Said::Done { ok: false, message, .. }) => return IsolateAnswer::Threw(message.unwrap_or_default()),
                        Ok(Said::Phase { name }) => {
                            api.phase(&name);
                            continue;
                        }
                        Ok(Said::Call { id, tool, input }) => (id, call(api.clone(), tool, input)),
                        Ok(Said::Agent { id, scarf, brief }) => {
                            steps += 1;
                            (id, agent(api.clone(), StepId(steps), scarf, brief))
                        }
                    };
                    made += 1;
                    if made > CALLS {
                        return IsolateAnswer::Cut(format!("the run made more than {CALLS} calls"));
                    }
                    calls.push(answer.map(move |answer| (id, answer)));
                }
                Some((id, answer)) = calls.next(), if !calls.is_empty() => {
                    heard = self.world.clock.now();
                    let reply = format!("{}\n", json!({ "id": id, "answer": answer }));
                    if input.write_all(reply.as_bytes()).await.is_err() {
                        return IsolateAnswer::Crashed("the run's channel closed before it answered".to_owned());
                    }
                }
                () = quiet => return IsolateAnswer::Cut(format!("the run said nothing for {} s while no call of its waited", QUIET.as_secs())),
            }
        }
    }
}

fn call(api: Arc<dyn IsolateApi>, tool: String, input: Value) -> BoxFuture<'static, Answer> {
    async move {
        match tool.parse::<ToolId>() {
            Ok(tool) => api.call(&tool, input).await,
            Err(error) => refused(RefusalKind::Invalid, error.to_string()),
        }
    }
    .boxed()
}

fn agent(api: Arc<dyn IsolateApi>, step: StepId, scarf: String, brief: String) -> BoxFuture<'static, Answer> {
    async move {
        match scarf.parse::<ScarfId>() {
            Ok(scarf) => api.agent(step, scarf, Brief::new(brief)).await,
            Err(error) => refused(RefusalKind::Invalid, error.to_string()),
        }
    }
    .boxed()
}
