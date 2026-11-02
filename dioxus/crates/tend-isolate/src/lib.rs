//! The isolate: an agent's code runs in QuickJS embedded in the daemon, as its session, under size,
//! call, memory and time limits. The engine has no host bindings: no console, timers, clock, module
//! loader, file, process or network. Every call the code makes, a tool call or a workflow's
//! `agent()`, comes back through `IsolateApi`, which the caller binds to the session's own admit,
//! gate and call, so the code is judged like the session's own calls. The shim (`shim.js`, F10) is
//! the only Tend JS.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, mpsc};
use std::thread;
use std::time::Duration;

use futures::channel::oneshot;
use futures::future::{self, BoxFuture};
use futures::stream::FuturesUnordered;
use futures::{FutureExt, StreamExt};
use rquickjs::context::intrinsic::{Eval, Json, MapSet, Promise, Proxy, RegExp, RegExpCompiler, TypedArrays, WeakRef};
use rquickjs::{CatchResultExt, Context, Ctx, Function, Persistent, Runtime};
use serde::Deserialize;
use serde_json::{Value, json};
use tend_sdk::world::{Clock, Instant};
use tend_sdk::{Answer, Brief, Refusal, RefusalKind, ScarfId, SessionId, SessionLookup, ToolId, World};

/// The most a source may hold.
pub const SOURCE_BYTES: usize = 256 * 1024;
/// The longest message the code may send Tend.
pub const LINE_BYTES: usize = 64 * 1024;
/// The most the messages the code sends before it waits may hold together.
pub const SENT_BYTES: usize = 1024 * 1024;
/// The most calls, tool calls and `agent()` steps together, one run may make.
pub const CALLS: usize = 128;
/// How long the code itself may run, by the world's clock; time its calls wait on does not count.
pub const BUSY: Duration = Duration::from_secs(300);
/// The memory the run's engine may hold.
pub const MEMORY_BYTES: usize = 256 * 1024 * 1024;
/// The stack of the thread a run's engine runs on.
const THREAD_STACK_BYTES: usize = 8 * 1024 * 1024;
/// The stack the code may use, well inside its thread's, so deep recursion throws a `RangeError`.
const CODE_STACK_BYTES: usize = 4 * 1024 * 1024;

pub mod saved;

const SHIM: &str = include_str!("shim.js");

/// The language's own intrinsics and nothing more: no `Date` or `performance`, which read the
/// host's clock.
type Intrinsics = (Eval, RegExpCompiler, RegExp, Json, Proxy, MapSet, TypedArrays, Promise, WeakRef);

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

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// An `agent()` call's place in its run: the first the code makes is step 1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct StepId(pub u32);

/// What one `agent()` asks for: the scarf its Tendy wears, its brief, and, when the script names
/// them, the model it runs on and the schema its answer takes; and the earlier steps it waited on,
/// those whose answers the code heard just before it made this one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentCall {
    pub scarf: ScarfId,
    pub brief: Brief,
    pub model: Option<String>,
    pub schema: Option<Value>,
    pub after: Vec<StepId>,
}

/// How the code reaches Tend; it reports through this and nothing else. Each call is made as the
/// code sends it, in order, before the run reads the next message.
pub trait IsolateApi: Send + Sync {
    fn call(&self, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer>;
    fn agent(&self, step: StepId, call: AgentCall) -> BoxFuture<'_, Answer>;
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
    /// The engine failed, or the code said what Tend cannot read, before it answered.
    Crashed(String),
    /// The run never started.
    Refused(Refusal),
}

/// What the code says, one message each.
#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
enum Said {
    Call { id: u64, tool: String, input: Value },
    Agent { id: u64, scarf: String, brief: String, model: Option<String>, schema: Option<Value>, heard: usize },
    Phase { name: String },
    Done { ok: bool, value: Option<Value>, message: Option<String> },
}

/// Which steps each step waited on, read from the order the code heard their answers in.
#[derive(Default)]
struct Order {
    /// Each `agent()` message's step.
    steps: BTreeMap<u64, StepId>,
    /// Steps in the order their answers were handed to the code.
    replied: Vec<StepId>,
    /// How many answers the last step made after a new one was heard had heard, and the steps it
    /// waited on.
    seen: usize,
    waited: Vec<StepId>,
}

impl Order {
    /// The steps a step made having heard `heard` answers waited on: those heard since the last
    /// step that heard a new one, else the steps that one waited on (it is that one's sibling).
    fn after(&mut self, heard: usize) -> Vec<StepId> {
        let heard = heard.min(self.replied.len());
        if heard > self.seen {
            self.waited = self.replied[self.seen..heard].to_vec();
            self.waited.sort();
            self.seen = heard;
        }
        self.waited.clone()
    }
}

/// What a run's engine and Tend share: the messages the code sent that Tend has not read, the time
/// the code has left (spent only while it runs) and why the run was cut. The engine's interrupt
/// handler asks it, so code that never yields still ends.
struct Watch {
    clock: Arc<dyn Clock>,
    sent: Mutex<Vec<String>>,
    /// The time left, and since when the code has been running.
    time: Mutex<(Duration, Option<Instant>)>,
    cut: Mutex<Option<String>>,
}

impl Watch {
    /// Keeps `line` for Tend unless it passes a limit, which cuts the run instead; nothing more is
    /// kept once the run is cut.
    fn send(&self, line: String) {
        if lock(&self.cut).is_some() {
            return;
        }
        let mut sent = lock(&self.sent);
        let bytes = sent.iter().map(String::len).sum::<usize>() + line.len();
        match () {
            () if line.len() > LINE_BYTES => self.cut(format!("the run sent a message longer than {} KiB", LINE_BYTES / 1024)),
            () if sent.len() >= CALLS => self.cut(format!("the run sent more than {CALLS} messages before it waited")),
            () if bytes > SENT_BYTES => self.cut(format!("the run sent more than {} KiB before it waited", SENT_BYTES / 1024)),
            () => sent.push(line),
        }
    }

    fn cut(&self, why: String) {
        lock(&self.cut).get_or_insert(why);
    }

    fn start(&self) {
        lock(&self.time).1 = Some(self.clock.now());
    }

    fn stop(&self) {
        let mut time = lock(&self.time);
        if let Some(since) = time.1.take() {
            time.0 = time.0.saturating_sub(self.clock.now().since(since));
        }
    }

    fn interrupt(&self) -> bool {
        let (left, since) = *lock(&self.time);
        if since.is_some_and(|since| self.clock.now().since(since) >= left) {
            self.cut(format!("the run's code ran longer than {} s", BUSY.as_secs()));
        }
        lock(&self.cut).is_some()
    }
}

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the code sent before it waited, or how the run ended.
type Slice = Result<Vec<String>, IsolateAnswer>;

/// One run's engine, on a thread of its own so code that runs long holds no worker of the daemon:
/// Tend hands it each answer and awaits what the code sent. Dropping it cuts the code and ends the
/// thread.
struct Engine {
    answers: mpsc::Sender<(String, oneshot::Sender<Slice>)>,
    watch: Arc<Watch>,
}

impl Engine {
    /// Starts a fresh engine running `src` and awaits what it sent before it waited.
    async fn start(clock: Arc<dyn Clock>, src: String) -> Result<(Engine, Vec<String>), IsolateAnswer> {
        let watch = Arc::new(Watch { clock, sent: Mutex::default(), time: Mutex::new((BUSY, None)), cut: Mutex::default() });
        let (answers, asked) = mpsc::channel();
        let (first, started) = oneshot::channel();
        let serving = watch.clone();
        thread::Builder::new()
            .name("tend-isolate".to_owned())
            .stack_size(THREAD_STACK_BYTES)
            .spawn(move || serve(&serving, &src, first, &asked))
            .map_err(|error| IsolateAnswer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("the run's thread could not start: {error}") }))?;
        let engine = Engine { answers, watch };
        let sent = ended(started.await)?;
        Ok((engine, sent))
    }

    /// Hands the code `reply` and awaits what it sent before it waited again.
    async fn answer(&self, reply: String) -> Slice {
        let (back, slice) = oneshot::channel();
        match self.answers.send((reply, back)) {
            Ok(()) => ended(slice.await),
            Err(_) => Err(engine_gone()),
        }
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.watch.cut("the run was dropped".to_owned());
    }
}

fn ended(slice: Result<Slice, oneshot::Canceled>) -> Slice {
    slice.unwrap_or_else(|_| Err(engine_gone()))
}

fn engine_gone() -> IsolateAnswer {
    IsolateAnswer::Crashed("the run's engine ended before it answered".to_owned())
}

/// The engine's thread: a fresh runtime and context run `src`, then each answer, until the run ends
/// or Tend drops it.
fn serve(watch: &Arc<Watch>, src: &str, first: oneshot::Sender<Slice>, asked: &mpsc::Receiver<(String, oneshot::Sender<Slice>)>) {
    let js = match Js::new(watch.clone()) {
        Ok(js) => js,
        Err(error) => {
            let _ = first.send(Err(IsolateAnswer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("QuickJS could not start: {error}") })));
            return;
        }
    };
    let sending = watch.clone();
    let started = js.slice(|ctx| {
        let send = Function::new(ctx.clone(), move |line: String| sending.send(line))?;
        let shim: Function = ctx.eval(SHIM)?;
        let settle: Function = shim.call((send, src))?;
        Ok(Persistent::save(&ctx, settle))
    });
    let settle = match started {
        Ok(settle) => settle,
        Err(end) => {
            let _ = first.send(Err(end));
            return;
        }
    };
    let mut back = first;
    loop {
        if back.send(Ok(js.take_sent())).is_err() {
            return;
        }
        let Ok((reply, next)) = asked.recv() else { return };
        back = next;
        if let Err(end) = js.slice(|ctx| settle.clone().restore(&ctx)?.call::<_, ()>((reply,))) {
            let _ = back.send(Err(end));
            return;
        }
    }
}

/// A run's QuickJS runtime and context, which live and die on the engine's thread.
struct Js {
    context: Context,
    runtime: Runtime,
    watch: Arc<Watch>,
}

impl Js {
    fn new(watch: Arc<Watch>) -> rquickjs::Result<Js> {
        let runtime = Runtime::new()?;
        runtime.set_memory_limit(MEMORY_BYTES);
        runtime.set_max_stack_size(CODE_STACK_BYTES);
        let asked = watch.clone();
        runtime.set_interrupt_handler(Some(Box::new(move || asked.interrupt())));
        let context = Context::custom::<Intrinsics>(&runtime)?;
        Ok(Js { context, runtime, watch })
    }

    /// Runs `f`, then every job it queued, on the code's time.
    fn slice<R>(&self, f: impl FnOnce(Ctx<'_>) -> rquickjs::Result<R>) -> Result<R, IsolateAnswer> {
        self.watch.start();
        let ran = self.context.with(|ctx| f(ctx.clone()).catch(&ctx).map_err(|caught| caught.to_string()));
        let ran = ran.and_then(|value| self.jobs().map(|()| value));
        self.watch.stop();
        if let Some(why) = lock(&self.watch.cut).take() {
            return Err(IsolateAnswer::Cut(why));
        }
        ran.map_err(|why| cut_or(why, IsolateAnswer::Crashed))
    }

    fn jobs(&self) -> Result<(), String> {
        loop {
            match self.runtime.execute_pending_job() {
                Ok(true) => {}
                Ok(false) => return Ok(()),
                Err(job) => {
                    return Err(job.0.with(|ctx| ctx.catch().into_exception().map_or_else(|| "a job of the run failed".to_owned(), |error| error.to_string())));
                }
            }
        }
    }

    fn take_sent(&self) -> Vec<String> {
        std::mem::take(&mut lock(&self.watch.sent))
    }
}

/// The run's end for an error `why`: cut when it is QuickJS passing the memory limit, which code
/// may catch and rethrow, else `otherwise`.
fn cut_or(why: String, otherwise: fn(String) -> IsolateAnswer) -> IsolateAnswer {
    match why.contains("out of memory") {
        true => IsolateAnswer::Cut(format!("the run held more than {} MiB", MEMORY_BYTES / (1024 * 1024))),
        false => otherwise(why),
    }
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

pub struct Isolate {
    world: World,
    sessions: Arc<dyn SessionLookup>,
}

impl Isolate {
    /// Each run gets a fresh QuickJS runtime on a thread of its own, keeping time by `w`'s clock.
    pub fn new(w: World, sessions: Arc<dyn SessionLookup>) -> Isolate {
        Isolate { world: w, sessions }
    }

    /// Runs `src` as the session `s`, every call it makes going through `api`. Dropping the run
    /// cuts its code and ends its engine, as every way the run ends does.
    pub async fn run(&self, s: &SessionId, src: Source, api: Arc<dyn IsolateApi>) -> IsolateAnswer {
        if self.sessions.get(s).is_none() {
            return IsolateAnswer::Refused(Refusal { kind: RefusalKind::Gone, why: format!("the session {s} is not on the roster, so its code does not run") });
        }
        let (engine, mut sent) = match Engine::start(self.world.clock.clone(), src.0).await {
            Ok(started) => started,
            Err(end) => return end,
        };
        let mut calls = FuturesUnordered::new();
        let (mut made, mut steps) = (0, 0);
        let mut order = Order::default();
        loop {
            for line in sent {
                let said = serde_json::from_str::<Said>(&line);
                if let Ok(Said::Call { .. } | Said::Agent { .. }) = said {
                    made += 1;
                    if made > CALLS {
                        return IsolateAnswer::Cut(format!("the run made more than {CALLS} calls"));
                    }
                }
                let (id, answer): (u64, BoxFuture<'_, Answer>) = match said {
                    Err(_) => return IsolateAnswer::Crashed("the run said something Tend cannot read".to_owned()),
                    Ok(Said::Done { ok: true, value, .. }) => return IsolateAnswer::Returned(value.unwrap_or(Value::Null)),
                    Ok(Said::Done { ok: false, message, .. }) => return cut_or(message.unwrap_or_default(), IsolateAnswer::Threw),
                    Ok(Said::Phase { name }) => {
                        api.phase(&name);
                        continue;
                    }
                    Ok(Said::Call { id, tool, input }) => match tool.parse::<ToolId>() {
                        Ok(tool) => (id, api.call(&tool, input)),
                        Err(error) => (id, future::ready(refused(RefusalKind::Invalid, error.to_string())).boxed()),
                    },
                    Ok(Said::Agent { id, scarf, brief, model, schema, heard }) => {
                        steps += 1;
                        order.steps.insert(id, StepId(steps));
                        let after = order.after(heard);
                        match scarf.parse::<ScarfId>() {
                            Ok(scarf) => (id, api.agent(StepId(steps), AgentCall { scarf, brief: Brief::new(brief), model, schema, after })),
                            Err(error) => (id, future::ready(refused(RefusalKind::Invalid, error.to_string())).boxed()),
                        }
                    }
                };
                calls.push(answer.map(move |answer| (id, answer)));
            }
            let Some((id, answer)) = calls.next().await else {
                return IsolateAnswer::Cut("the run waits on nothing that can answer it".to_owned());
            };
            order.replied.extend(order.steps.get(&id));
            sent = match engine.answer(json!({ "id": id, "answer": answer }).to_string()).await {
                Ok(sent) => sent,
                Err(end) => return end,
            };
        }
    }
}
