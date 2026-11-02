//! Saved code (SC-02/03/04, from `D/sessions/saved-code.ts` and `code-run.ts`): a session keeps
//! code under a name with `code.save` and runs a saved program again with `code.run`, in the
//! isolate, as itself. Every call the program makes is the session's own `Cx::call`, so admission
//! and the gate judge it as they judge the session's own calls and a program adds no reach. The
//! shelf is the session's alone, kept in the state document so it outlives a handover; the person
//! reads it whole through `Saved::held`.

use std::collections::BTreeMap;
use std::pin::pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use futures::FutureExt;
use futures::channel::oneshot;
use futures::future::{self, BoxFuture, Either};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tend_sdk::{Answer, Cx, Done, Hand, Refusal, RefusalKind, Schema, SessionId, Tool, ToolId, Toolset, ToolsetId};
use tend_state::{Change, Key, Writer};
use tend_wire::r#gen::types::{
    CodeGetInput, CodeRemoveInput, CodeRunInput, CodeSaveInput, CodeSaveInputKind, SavedCode, SavedCodeEntry, SavedCodeKind, SavedCodeListing, SavedCodeRun,
    SavedCodeRunAnswer, SavedCodeRunCall, SavedCodeRuns, SavedCodeSaver,
};

use crate::{AgentCall, Isolate, IsolateAnswer, IsolateApi, Source, StepId, lock};

pub const NAME_MAX: usize = 40;
pub const SOURCE_MAX_BYTES: usize = 64 * 1024;
pub const ARGS_MAX_BYTES: usize = 16 * 1024;
pub const PER_SESSION: usize = 64;
pub const BYTES_PER_SESSION: usize = 1024 * 1024;
/// The runs a record keeps, newest last.
pub const RUNS_KEPT: usize = 20;
pub const RUN_ERROR_MAX: usize = 200;
/// How long a run may take, the time its calls wait to be judged included: inside the call
/// deadline every tool call has, so a run past it is refused and noted as this one, never cut unseen.
pub const RUN_WITHIN: Duration = tend_sdk::TOOL_DEADLINE.saturating_sub(Duration::from_secs(5));
/// The most a run's answer, its log included, may hold, as a tool result may.
pub const ANSWER_MAX_BYTES: usize = 64 * 1024;

const SAVE: ToolId = ToolId::from_static("code.save");
const LIST: ToolId = ToolId::from_static("code.list");
const GET: ToolId = ToolId::from_static("code.get");
const REMOVE: ToolId = ToolId::from_static("code.remove");
const RUN: ToolId = ToolId::from_static("code.run");
/// Every saved-code verb, which every agent's scarf picks.
pub const TOOLS: [ToolId; 5] = [SAVE, LIST, GET, REMOVE, RUN];

const NOT_A_TEND_TOOL: &str = "(not a Tend tool)";

type Args = BTreeMap<String, Value>;
type Shelf = BTreeMap<String, SavedCode>;

fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

fn invalid(why: impl Into<String>) -> Refusal {
    refusal(RefusalKind::Invalid, why)
}

fn json_bytes(value: &impl Serialize) -> usize {
    serde_json::to_vec(value).map_or(usize::MAX, |bytes| bytes.len())
}

fn record_bytes(record: &SavedCode) -> usize {
    record.source.len() + record.args.as_ref().map_or(0, json_bytes)
}

fn key_of(s: &SessionId) -> Result<Key, Refusal> {
    Key::parse(&format!("saved-code/{s}")).map_err(|error| invalid(error.to_string()))
}

fn session_of(cx: &Cx) -> Result<SessionId, Refusal> {
    match &cx.caller().who {
        Hand::Session(s) => Ok(s.clone()),
        _ => Err(refusal(RefusalKind::Denied, "saved code belongs to a session: only that session's own call reaches it")),
    }
}

fn check_limits(name: &str, source: &str, args: Option<&Args>) -> Result<(), Refusal> {
    let named = name.len() <= NAME_MAX
        && name.bytes().next().is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if !named {
        return Err(invalid(format!("a saved code's name is lowercase letters, digits and dashes, at most {NAME_MAX} characters; \"{name}\" is not")));
    }
    if source.is_empty() || source.len() > SOURCE_MAX_BYTES {
        return Err(invalid(format!("a saved source holds 1 to {SOURCE_MAX_BYTES} bytes; \"{name}\" holds {}", source.len())));
    }
    match args.map_or(0, json_bytes) {
        bytes if bytes > ARGS_MAX_BYTES => Err(invalid(format!("a saved code's args are at most {ARGS_MAX_BYTES} bytes of JSON; \"{name}\" has {bytes}"))),
        _ => Ok(()),
    }
}

fn kind_word(kind: &SavedCodeKind) -> &'static str {
    match kind {
        SavedCodeKind::Program => "program",
        SavedCodeKind::Render => "render",
        SavedCodeKind::Check => "check",
    }
}

fn entry_of(record: &SavedCode) -> SavedCodeEntry {
    SavedCodeEntry {
        name: record.name.clone(),
        kind: record.kind.clone(),
        sha256: record.sha256.clone(),
        revision: record.revision.clone(),
        saved_by: record.saved_by.clone(),
        saved_at: record.saved_at.clone(),
        runs: record.runs.clone(),
    }
}

fn missing(name: &str, shelf: &Shelf) -> Refusal {
    let closest = tend_sdk::wire::closest(name, shelf.keys().map(String::as_str));
    refusal(RefusalKind::Unknown { closest }, format!("your session has no saved code \"{name}\"; code.list names what it keeps"))
}

/// A run's note on its record's ledger: its error cut to its first line.
fn noted(mut run: SavedCodeRun) -> SavedCodeRun {
    run.error = run.error.map(|error| error.lines().next().unwrap_or_default().chars().take(RUN_ERROR_MAX).collect());
    run
}

/// The tool a program names, by its plain id or its MCP name as the program shows it
/// (`messages_mail`, `mcp__tend_8a8b__messages_mail`), whose first `_` stands for the id's first `.`.
fn tend_tool(named: &ToolId) -> Option<ToolId> {
    let plain = named.as_str().strip_prefix("mcp__").and_then(|rest| rest.split_once("__")).map_or(named.as_str(), |(_server, tool)| tool);
    let dotted = match plain.contains('.') {
        true => plain.to_owned(),
        false => plain.replacen('_', ".", 1),
    };
    ToolId::parse(dotted).ok().filter(|tool| *tool != RUN)
}

/// The program's source as the body the isolate runs: `tools.x(input)` and `tool(name, input)` reach
/// Tend through `call`, each answering `{result, isError, text}`, and the workflow verbs are out of
/// its reach.
fn program_body(source: &str, args: &Args) -> Result<Source, Refusal> {
    let args = serde_json::to_string(args).map_err(|error| invalid(error.to_string()))?;
    Source::new(format!(
        r#"const tool = async (name, input) => {{
  try {{
    const result = await call(String(name), input === undefined ? {{}} : input);
    return {{ result, isError: false, text: JSON.stringify(result) }};
  }} catch (error) {{
    return {{ result: null, isError: true, text: error instanceof Error ? String(error.message) : String(error) }};
  }}
}};
const tools = new Proxy(Object.create(null), {{ get: (_target, name) => typeof name === "string" && name !== "then" ? (input) => tool(name, input) : undefined }});
const program = ((agent, parallel, pipeline, phase, call) => (
{source}
))();
if (typeof program !== "function") throw new Error("a saved program is a function: async (tools, args) => {{ … }}");
return await program(tools, {args});"#
    ))
}

/// How a run reaches Tend: each call as the session's own, logged by the Tend tool it named. Once
/// Tend stops the session's turn (`stopped`), the refusal that stopped it cuts the run (`cut`).
struct RunApi {
    cx: Cx,
    log: Mutex<Vec<SavedCodeRunCall>>,
    stopped: Arc<AtomicBool>,
    cut: Mutex<Option<oneshot::Sender<Refusal>>>,
}

impl IsolateApi for RunApi {
    fn call(&self, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        let named = tool.clone();
        async move {
            let Some(tool) = tend_tool(&named) else {
                lock(&self.log).push(SavedCodeRunCall { tool: NOT_A_TEND_TOOL.to_owned(), is_error: true });
                return Answer::Refused(invalid(format!("\"{named}\" is not a Tend tool a saved program can call; it reaches Tend's tools only")));
            };
            let answer = self.cx.call(&tool, input).await;
            let logged = match &answer {
                Answer::Refused(Refusal { kind: RefusalKind::Unknown { .. }, .. }) => NOT_A_TEND_TOOL.to_owned(),
                _ => tool.to_string(),
            };
            lock(&self.log).push(SavedCodeRunCall { tool: logged, is_error: !matches!(answer, Answer::Done(_)) });
            if let (Answer::Refused(block), true) = (&answer, self.stopped.load(Ordering::Acquire))
                && let Some(cut) = lock(&self.cut).take()
            {
                // The run may already have ended; then nothing waits on the cut.
                let _ = cut.send(block.clone());
            }
            answer
        }
        .boxed()
    }

    fn agent(&self, _step: StepId, _call: AgentCall) -> BoxFuture<'_, Answer> {
        future::ready(Answer::Refused(refusal(RefusalKind::Denied, "a saved program reaches Tend's tools only; a workflow starts agents"))).boxed()
    }

    fn phase(&self, _name: &str) {}
}

/// Holds a session's one run, letting go when the run ends however it ends; the flag it holds is
/// raised when Tend stops the session's turn.
struct Running<'a> {
    held: &'a Mutex<BTreeMap<SessionId, Arc<AtomicBool>>>,
    s: SessionId,
    stopped: Arc<AtomicBool>,
}

impl<'a> Running<'a> {
    fn claim(held: &'a Mutex<BTreeMap<SessionId, Arc<AtomicBool>>>, s: &SessionId) -> Result<Running<'a>, Refusal> {
        let mut runs = lock(held);
        if runs.contains_key(s) {
            return Err(invalid("your session is already running a saved program; run the next when it answers"));
        }
        let stopped = Arc::new(AtomicBool::new(false));
        runs.insert(s.clone(), stopped.clone());
        Ok(Running { held, s: s.clone(), stopped })
    }
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        lock(self.held).remove(&self.s);
    }
}

/// Every session's saved code, and its runs in the isolate.
pub struct Saved {
    isolate: Arc<Isolate>,
    writer: Arc<Writer>,
    running: Mutex<BTreeMap<SessionId, Arc<AtomicBool>>>,
}

impl Saved {
    pub fn new(isolate: Arc<Isolate>, writer: Arc<Writer>) -> Saved {
        Saved { isolate, writer, running: Mutex::default() }
    }

    /// Tend stopped `s`'s turn: the refusal that stopped it, as its running program's call answers
    /// it, cuts the program, and `code.run` answers that refusal (TS 397b81b71, SC-03).
    pub fn turn_stopped(&self, s: &SessionId) {
        if let Some(stopped) = lock(&self.running).get(s) {
            stopped.store(true, Ordering::Release);
        }
    }

    /// What `s` saved, sources and all, by name: the person's read (28d542fe7). No session reads
    /// another's.
    pub fn held(&self, s: &SessionId) -> Vec<SavedCode> {
        self.shelf(s).values().cloned().collect()
    }

    fn shelf(&self, s: &SessionId) -> Arc<Shelf> {
        let doc = self.writer.watch().borrow().clone();
        key_of(s).ok().and_then(|key| doc.get::<Shelf>(&key).ok().flatten()).unwrap_or_default()
    }

    /// Changes `s`'s shelf as `f` leaves it, writing nothing when `f` refuses.
    async fn change<T>(&self, s: &SessionId, f: impl FnOnce(&mut Shelf) -> Result<T, Refusal>) -> Result<T, Refusal> {
        let key = key_of(s)?;
        let mut out = None;
        let committed = self
            .writer
            .commit(|doc| {
                let changed = doc.get::<Shelf>(&key).map_err(|error| invalid(error.to_string())).and_then(|shelf| {
                    let mut shelf = shelf.map(|shelf| (*shelf).clone()).unwrap_or_default();
                    let answer = f(&mut shelf)?;
                    match shelf.is_empty() {
                        true => doc.remove(&key),
                        false => doc.put(key.clone(), &shelf).map_err(|error| invalid(error.to_string()))?,
                    }
                    Ok(answer)
                });
                let change = if changed.is_ok() { Change::Write } else { Change::Discard };
                out = Some(changed);
                change
            })
            .await;
        match (committed, out) {
            (Err(fault), _) => Err(refusal(RefusalKind::Unreachable, fault.to_string())),
            (Ok(_), Some(out)) => out,
            (Ok(_), None) => Err(refusal(RefusalKind::Unreachable, "the state document did not take the change")),
        }
    }

    async fn save(&self, cx: &Cx, input: CodeSaveInput) -> Result<SavedCodeEntry, Refusal> {
        let s = session_of(cx)?;
        check_limits(&input.name, &input.source, input.args.as_ref())?;
        let callsign =
            cx.roster().get(&s).map(|entry| entry.callsign.clone()).ok_or_else(|| refusal(RefusalKind::Gone, format!("{s} is not on the roster")))?;
        let kind = match input.kind {
            CodeSaveInputKind::Program => SavedCodeKind::Program,
            CodeSaveInputKind::Render => SavedCodeKind::Render,
            CodeSaveInputKind::Check => SavedCodeKind::Check,
        };
        let sha256: String = Sha256::digest(input.source.as_bytes()).iter().map(|byte| format!("{byte:02x}")).collect();
        let saved_at = cx.world().clock.wall().to_string();
        let saved_by = SavedCodeSaver { session: s.to_string(), callsign };
        self.change(&s, move |shelf| {
            let standing = shelf.get(&input.name);
            if let Some(standing) = standing
                && standing.kind != kind
            {
                return Err(invalid(format!(
                    "\"{}\" was saved as a {}, and a name keeps its kind; remove it first or save under another name",
                    input.name,
                    kind_word(&standing.kind)
                )));
            }
            if standing.is_none() && shelf.len() >= PER_SESSION {
                return Err(invalid(format!("a session keeps at most {PER_SESSION} saved code; remove one first")));
            }
            let revision = standing.and_then(|standing| standing.revision.as_u64()).unwrap_or(0) + 1;
            let record = SavedCode {
                name: input.name.clone(),
                kind,
                sha256,
                revision: revision.into(),
                saved_by,
                saved_at,
                runs: None,
                source: input.source,
                args: input.args,
            };
            let entry = entry_of(&record);
            shelf.insert(input.name, record);
            match shelf.values().map(record_bytes).sum::<usize>() > BYTES_PER_SESSION {
                true => Err(invalid(format!("a session keeps at most {BYTES_PER_SESSION} bytes of saved code; remove some first"))),
                false => Ok(entry),
            }
        })
        .await
    }

    /// Forgets what `ended` saved: saved code goes with its session's archive, as D11's sweep
    /// removes it.
    pub async fn forget(&self, ended: &[SessionId]) {
        let keys: Vec<Key> = ended.iter().filter_map(|s| key_of(s).ok()).collect();
        let forgotten = self
            .writer
            .commit(|doc| {
                keys.iter().for_each(|key| doc.remove(key));
                Change::Write
            })
            .await;
        if let Err(fault) = forgotten {
            tracing::warn!(%fault, "the saved code of ended sessions was not forgotten");
        }
    }

    fn list(&self, cx: &Cx) -> Result<SavedCodeListing, Refusal> {
        Ok(SavedCodeListing { code: self.shelf(&session_of(cx)?).values().map(entry_of).collect() })
    }

    fn get(&self, cx: &Cx, input: &CodeGetInput) -> Result<SavedCode, Refusal> {
        let shelf = self.shelf(&session_of(cx)?);
        shelf.get(&input.name).cloned().ok_or_else(|| missing(&input.name, &shelf))
    }

    async fn remove(&self, cx: &Cx, input: CodeRemoveInput) -> Result<Done, Refusal> {
        let name = input.name;
        self.change(&session_of(cx)?, |shelf| shelf.remove(&name).map(|_| Done::new("removed", name.as_str())).ok_or_else(|| missing(&name, shelf))).await
    }

    async fn run(&self, cx: &Cx, input: CodeRunInput) -> Result<SavedCodeRunAnswer, Refusal> {
        let s = session_of(cx)?;
        let args = input.args.unwrap_or_default();
        if json_bytes(&args) > ARGS_MAX_BYTES {
            return Err(invalid(format!("a saved program's args are at most {ARGS_MAX_BYTES} bytes of JSON")));
        }
        let running = Running::claim(&self.running, &s)?;
        let shelf = self.shelf(&s);
        let record = shelf.get(&input.name).ok_or_else(|| missing(&input.name, &shelf))?;
        if record.kind != SavedCodeKind::Program {
            return Err(invalid(format!("\"{}\" is a {}; only a program runs", record.name, kind_word(&record.kind))));
        }
        let body = program_body(&record.source, &args)?;
        let (cut, blocked) = oneshot::channel();
        let api = Arc::new(RunApi { cx: cx.clone(), log: Mutex::default(), stopped: running.stopped.clone(), cut: Mutex::new(Some(cut)) });
        let (clock, timers) = (&cx.world().clock, &cx.world().timers);
        let (started, at) = (clock.now(), clock.wall());
        let ran = pin!(self.isolate.run(&s, body, api.clone()));
        let past = pin!(timers.sleep_until(started + RUN_WITHIN));
        let blocked = blocked.map(|block| block.map_or_else(|_| future::pending().left_future(), |block| future::ready(block).right_future())).flatten();
        let answer = match future::select(ran, future::select(past, pin!(blocked))).await {
            Either::Left((answer, _)) => answer,
            Either::Right((Either::Left(_), _)) => IsolateAnswer::Cut(format!("it ran past {} s", RUN_WITHIN.as_secs())),
            Either::Right((Either::Right((block, _)), _)) => IsolateAnswer::Refused(block),
        };
        let ms = u64::try_from(clock.now().since(started).as_millis()).unwrap_or(u64::MAX);
        let name = &record.name;
        let settled = match answer {
            IsolateAnswer::Returned(result) => {
                let answered = SavedCodeRunAnswer { result, log: lock(&api.log).clone(), ms: ms.into() };
                match json_bytes(&answered) > ANSWER_MAX_BYTES {
                    true => Err(invalid(format!("the saved program \"{name}\" answered more than {} KiB with its log; return less", ANSWER_MAX_BYTES / 1024))),
                    false => Ok(answered),
                }
            }
            IsolateAnswer::Threw(message) => Err(invalid(format!("the saved program \"{name}\" threw: {message}"))),
            IsolateAnswer::Cut(why) | IsolateAnswer::Crashed(why) => Err(invalid(format!("the saved program \"{name}\" was stopped: {why}"))),
            IsolateAnswer::Refused(refused) => Err(refused),
        };
        let run =
            noted(SavedCodeRun { at: at.to_string(), ms: ms.into(), ok: settled.is_ok(), error: settled.as_ref().err().map(|refused| refused.why.clone()) });
        if let Err(refused) = self.note(&s, record, run).await {
            tracing::warn!(name, why = refused.why, "the run of a saved program was not noted on its ledger");
        }
        settled
    }

    /// Notes `run` on the record it ran, unless the record was saved again or removed meanwhile
    /// (9cfa5a38a).
    async fn note(&self, s: &SessionId, ran: &SavedCode, run: SavedCodeRun) -> Result<(), Refusal> {
        self.change(s, |shelf| {
            let Some(standing) = shelf
                .get_mut(&ran.name)
                .filter(|standing| standing.revision == ran.revision && standing.sha256 == ran.sha256 && standing.saved_at == ran.saved_at)
            else {
                return Ok(());
            };
            let runs = standing.runs.take().unwrap_or(SavedCodeRuns { count: 0.into(), recent: Vec::new() });
            let mut recent = runs.recent;
            recent.push(run);
            let dropped = recent.len().saturating_sub(RUNS_KEPT);
            recent.drain(..dropped);
            standing.runs = Some(SavedCodeRuns { count: (runs.count.as_u64().unwrap_or(0) + 1).into(), recent });
            Ok(())
        })
        .await
    }
}

/// The saved code the daemon serves once it is composed: the toolset is listed before the state
/// document it keeps the shelves in is open.
#[derive(Default)]
pub struct Late(OnceLock<Arc<Saved>>);

impl Late {
    pub fn serve(&self, saved: Arc<Saved>) {
        let _ = self.0.set(saved);
    }

    fn saved(&self) -> Result<&Saved, Refusal> {
        self.0.get().map(Arc::as_ref).ok_or_else(|| refusal(RefusalKind::Unreachable, "saved code is not served yet"))
    }
}

/// The saved-code verbs, served by `late`.
pub fn toolset(late: Arc<Late>) -> Toolset {
    let verb = |id: ToolId| Arc::new(Verb { id, late: late.clone() }) as Arc<dyn Tool>;
    Toolset { id: ToolsetId::from_static("code"), tools: TOOLS.map(verb).to_vec(), settings: Vec::new(), secrets: Vec::new() }
}

struct Verb {
    id: ToolId,
    late: Arc<Late>,
}

fn decode<T: DeserializeOwned>(input: Value) -> Result<T, Refusal> {
    serde_json::from_value(input).map_err(|error| invalid(error.to_string()))
}

fn json_of(value: impl Serialize) -> Result<Value, Refusal> {
    serde_json::to_value(value).map_err(|error| invalid(error.to_string()))
}

fn name_schema() -> Value {
    json!({ "type": "string", "pattern": "^[a-z0-9][a-z0-9-]*$", "maxLength": NAME_MAX })
}

impl Tool for Verb {
    fn id(&self) -> ToolId {
        self.id.clone()
    }

    fn input(&self) -> Schema {
        let named = |description: &str| json!({ "type": "object", "properties": { "name": name_schema() }, "required": ["name"], "additionalProperties": false, "description": description });
        Schema(match self.id.as_str() {
            "code.save" => json!({
                "type": "object",
                "properties": {
                    "name": name_schema(),
                    "kind": { "type": "string", "enum": ["program", "render", "check"] },
                    "source": { "type": "string", "minLength": 1 },
                    "args": { "type": "object" },
                },
                "required": ["name", "kind", "source"],
                "additionalProperties": false,
                "description": "Keeps code in your session under a name, to run again with new arguments through code.run. `kind` is program (a source `async (tools, args) => { … }`), render or check; only a program runs. A name keeps the kind it was first saved with, and saving it again replaces its source and bumps its revision. `args` describes the arguments it takes. It goes with your session, and no other session reads it. Answers {name, kind, sha256, revision, savedBy: {session, callsign}, savedAt}.",
            }),
            "code.list" => json!({
                "type": "object",
                "properties": {},
                "additionalProperties": false,
                "description": "The code your session saved, without sources: {code: [{name, kind, sha256, revision, savedBy, savedAt, runs?}]}. A program that ran carries runs: {count, recent} with its last 20 runs, each {at, ms, ok, error?}.",
            }),
            "code.get" => named("One piece of code your session saved, by name: {name, kind, source, args?, sha256, revision, savedBy, savedAt, runs?}."),
            "code.remove" => named("Forgets one piece of code your session saved, by name."),
            _ => json!({
                "type": "object",
                "properties": { "name": name_schema(), "args": { "type": "object" } },
                "required": ["name"],
                "additionalProperties": false,
                "description": "Runs a program your session saved, by name, with `args`, in Tend's isolate. Its `tools.messages_mail(input)`, the same by the MCP name your program shows (`tools.mcp__tend_…__messages_mail(input)`) or `tool(\"messages.mail\", input)` calls a Tend tool as your session, judged exactly as your own call, so a program adds no reach; it reaches only Tend's tools. Each call resolves {result, isError, text}: a refusal is `isError` with its words in `text`, and the program goes on. Your session runs one program at a time. Answers {result, log: [{tool, isError}], ms}; a program that throws, runs past 55 s (waits to be judged included) or answers more than 64 KiB is refused, saying why. A run is cut after 128 calls to Tend.",
            }),
        })
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let saved = self.late.saved();
            let answer = async {
                let saved = saved?;
                match self.id.as_str() {
                    "code.save" => json_of(saved.save(cx, decode(input)?).await?),
                    "code.list" => json_of(saved.list(cx)?),
                    "code.get" => json_of(saved.get(cx, &decode(input)?)?),
                    "code.remove" => json_of(saved.remove(cx, decode(input)?).await?),
                    _ => json_of(saved.run(cx, decode(input)?).await?),
                }
            };
            match answer.await.and_then(|value| serde_json::from_value::<Done>(value).map_err(|error| invalid(error.to_string()))) {
                Ok(done) => Answer::Done(done),
                Err(refused) => Answer::Refused(refused),
            }
        }
        .boxed()
    }
}
