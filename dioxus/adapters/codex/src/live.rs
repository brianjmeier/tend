//! A running Codex, spoken to as `app-server` JSON-RPC lines over its standard input and output:
//! the requests that open its thread, then turns on that thread, and the plan's hook answering each
//! of its own asks.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use futures::channel::{mpsc, oneshot};
use futures::future::{BoxFuture, Either, select};
use futures::io::BufReader;
use futures::stream::BoxStream;
use futures::{AsyncBufReadExt, FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{Delivery, DeliveryFault, Hook, Interrupt, LaunchPlan, LaunchRefusal, Mode, ProgramEvent, Running, World};
use tend_world::{Bytes, Command, Exit, Piped};

use crate::input::Input;
use crate::launch::{self, DOOR};
use crate::translate::translate;

/// How long an ask waits on the hook before it is declined; the helper's own patience (140 s)
/// runs out first. Codex waits on an ask for ever.
pub(crate) const PATIENCE: Duration = Duration::from_secs(150);

/// The asks the gate answers: Codex's own commands and file changes.
const COMMAND_ASK: &str = "item/commandExecution/requestApproval";
const CHANGE_ASK: &str = "item/fileChange/requestApproval";

/// `program` in `cwd`, on the daemon's environment with `own` over it.
pub(crate) fn command(w: &World, program: impl Into<PathBuf>, args: Vec<String>, cwd: &Path, own: Vec<(String, String)>) -> Command {
    let mut env = w.env.vars();
    env.extend(own);
    Command { program: program.into(), args, cwd: cwd.to_owned(), env: env.into_iter().collect(), stdin: Bytes::new() }
}

/// What the reader and the caller share.
#[derive(Default)]
struct Shared {
    /// A turn was asked for or is running.
    busy: AtomicBool,
    gone: AtomicBool,
    /// The running turn, once Codex names it.
    turn: Mutex<Option<String>>,
    /// Requests waiting on their answer, by id; emptied when Codex's output ends.
    waiting: Mutex<HashMap<u64, oneshot::Sender<Value>>>,
    /// Each file change Codex opened, by its item's id, for the hook's question.
    changes: Mutex<HashMap<String, Change>>,
    next: AtomicU64,
}

/// What the port saw of one file change Codex opened.
#[derive(Default)]
struct Change {
    /// Its changes as last reported.
    changes: Value,
    /// How often its changes were reported again since it opened.
    revision: u64,
    /// The revision the gate judged, once it judged one.
    judged: Option<u64>,
    /// Its id came twice, so an ask naming it names no one change.
    doubled: bool,
}

impl Shared {
    fn turn(&self) -> Option<String> {
        self.turn.lock().unwrap_or_else(PoisonError::into_inner).clone()
    }

    fn set_turn(&self, turn: Option<String>) {
        self.busy.store(turn.is_some(), Ordering::SeqCst);
        *self.turn.lock().unwrap_or_else(PoisonError::into_inner) = turn;
    }

    fn waiting(&self) -> std::sync::MutexGuard<'_, HashMap<u64, oneshot::Sender<Value>>> {
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn changes(&self) -> std::sync::MutexGuard<'_, HashMap<String, Change>> {
        self.changes.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub(crate) struct Live {
    input: Input,
    events: mpsc::UnboundedReceiver<ProgramEvent>,
    shared: Arc<Shared>,
    thread: String,
    turn_facts: Value,
    /// Dropping it ends the reader, and with it the program's group.
    _alive: oneshot::Sender<()>,
}

/// The fields of a command ask the gate judges (`command`, `cwd`, `kind`) or that grant nothing
/// (which item, when, why, and how Codex reads the command for display). Any other field that is
/// not null (an amendment, a network context, another environment) is more than the gate saw.
const COMMAND_FIELDS: [&str; 10] = ["command", "cwd", "kind", "threadId", "turnId", "itemId", "startedAtMs", "approvalId", "reason", "commandActions"];

/// As `COMMAND_FIELDS`, for a file change ask: a `grantRoot` is more than the gate saw.
const CHANGE_FIELDS: [&str; 6] = ["changes", "threadId", "turnId", "itemId", "startedAtMs", "reason"];

/// Whether every field of `params` that is not null is one of `fields`.
fn only(params: &Value, fields: &[&str]) -> bool {
    params.as_object().is_some_and(|given| given.iter().all(|(field, value)| value.is_null() || fields.contains(&field.as_str())))
}

/// Prints the folder `$1`, then the folder `$2`, each as the file system resolves it: symlinks
/// followed, then `..` taken, as the system takes them when Codex runs a command there.
pub(crate) const RESOLVE: &str = r#"cd -P -- "$1" && pwd -P && cd -P -- "$2" && pwd -P"#;

/// The folder `asked` as the file system resolves it, when it stays inside `work` resolved the same
/// way. A folder that is not there, or that the resolving cannot print plainly, is None.
pub(crate) async fn ran_in(w: &World, work: &Path, asked: &Path) -> Option<PathBuf> {
    let folders = [work.to_str()?, asked.to_str()?].map(str::to_owned);
    let printed = w.processes.run(Command::new("/bin/sh", "/").args(["-c", RESOLVE, "sh"]).args(folders)).await;
    if printed.exit != Exit::Code(0) {
        return None;
    }
    let printed = std::str::from_utf8(&printed.stdout).ok()?.strip_suffix('\n')?;
    let [work, asked] = printed.split('\n').collect::<Vec<_>>()[..] else { return None };
    Path::new(asked).starts_with(work).then(|| PathBuf::from(asked))
}

/// One of Codex's own asks as the gate judges it: the hook's question in Claude Code's input
/// shape, and the file change it names at the revision the question was asked about.
struct Asked {
    question: Value,
    change: Option<(String, u64)>,
}

impl Asked {
    /// A command as `shell` in the folder it will run in; a file change as `apply_patch` on the
    /// changes the ask carries, else its item's as last reported. None for an ask whose grant the
    /// gate cannot judge whole, which is declined.
    async fn of(method: &str, params: &Value, shared: &Shared, asks: &Asks) -> Option<Asked> {
        let work = asks.cwd.as_path();
        if method == COMMAND_ASK {
            if !only(params, &COMMAND_FIELDS) || !matches!(params["kind"].as_str(), None | Some("command")) {
                return None;
            }
            let command = params["command"].as_str()?;
            let asked = params["cwd"].as_str().map_or_else(|| work.to_owned(), |cwd| work.join(cwd));
            let cwd = ran_in(&asks.world, work, &asked).await?;
            return Some(Asked { question: json!({ "tool_name": "shell", "tool_input": { "command": command }, "cwd": cwd }), change: None });
        }
        if method != CHANGE_ASK || !only(params, &CHANGE_FIELDS) {
            return None;
        }
        let item = params["itemId"].as_str()?;
        let seen = shared.changes();
        let change = match seen.get(item) {
            Some(change) if change.doubled || change.judged.is_some_and(|judged| judged != change.revision) => return None,
            Some(change) => Some((item.to_owned(), change.revision)),
            None => None,
        };
        let changes = match &params["changes"] {
            Value::Null => seen.get(item)?.changes.clone(),
            carried => carried.clone(),
        };
        Some(Asked { question: json!({ "tool_name": "apply_patch", "tool_input": { "changes": changes }, "cwd": work }), change })
    }

    /// Whether what the gate judged still stands: the change it named was not reported again
    /// meanwhile and its id came once. Marks it judged.
    fn holds(&self, shared: &Shared) -> bool {
        let Some((item, revision)) = &self.change else { return true };
        let mut seen = shared.changes();
        let Some(change) = seen.get_mut(item) else { return false };
        change.judged = Some(*revision);
        !change.doubled && change.revision == *revision
    }
}

/// Whether the hook let the call run: it ended well and said nothing, or said allow. A refusal, a
/// failure, an answer it cannot read or no answer within `PATIENCE` is a decline.
async fn allowed(asks: &Asks, question: &Value) -> bool {
    let Asks { world: w, hook, cwd } = asks;
    let mut args = hook.args.clone();
    args.push(DOOR.to_owned());
    let own = hook.env.iter().map(|(key, value)| (key.clone(), value.clone())).collect();
    let asked = Command { stdin: Bytes::from(question.to_string()), ..command(w, &hook.command, args, cwd, own) };
    let late = w.timers.sleep_until(w.clock.now() + PATIENCE);
    let Either::Left((said, _)) = select(w.processes.run(asked), late).await else { return false };
    if said.exit != Exit::Code(0) {
        return false;
    }
    let text = String::from_utf8_lossy(&said.stdout);
    text.trim().is_empty() || serde_json::from_str::<Value>(&text).is_ok_and(|said| said["hookSpecificOutput"]["permissionDecision"] == "allow")
}

/// The answer to one of Codex's own asks: a command or a file change is accepted only when the
/// hook allows exactly what accepting grants, and any other ask is refused.
async fn answer_ask(asks: &Asks, id: Value, method: &str, params: &Value, shared: &Shared) -> Value {
    if method != COMMAND_ASK && method != CHANGE_ASK {
        return json!({ "id": id, "error": { "code": -32000, "message": "Tend cannot answer this ask, so it is refused" } });
    }
    let asked = Asked::of(method, params, shared, asks).await;
    let accepted = match asked {
        Some(asked) => allowed(asks, &asked.question).await && asked.holds(shared),
        None => false,
    };
    json!({ "id": id, "result": { "decision": if accepted { "accept" } else { "decline" } } })
}

/// How a launch opens Codex's thread.
pub(crate) struct Opening {
    pub(crate) launched: ProgramEvent,
    /// The folder of the skills the launch wrote, if it wrote any.
    pub(crate) skills: Option<String>,
    pub(crate) plan: LaunchPlan,
}

/// What the reader needs to answer Codex's asks: the plan's hook, run in its working folder.
struct Asks {
    world: World,
    hook: Hook,
    cwd: PathBuf,
}

/// What one line of Codex's output does besides its events: answers a waiting request, has an ask
/// answered without holding up the lines after it, names the running turn, or remembers a file
/// change's changes as Codex reports them.
fn follow(line: &str, shared: &Arc<Shared>, input: &Input, asks: &Arc<Asks>) {
    let Ok(frame) = serde_json::from_str::<Value>(line) else { return };
    match (frame.get("id"), frame.get("method").and_then(Value::as_str)) {
        (Some(id), Some(method)) => {
            let (id, method, shared, input, asks) = (id.clone(), method.to_owned(), shared.clone(), input.clone(), asks.clone());
            tokio::spawn(async move {
                let reply = answer_ask(&asks, id, &method, &frame["params"], &shared).await;
                let _ = input.send(&reply).await;
            });
        }
        (Some(id), None) => {
            if let Some(answer) = id.as_u64().and_then(|id| shared.waiting().remove(&id)) {
                let _ = answer.send(frame);
            }
        }
        (None, Some("turn/started")) => shared.set_turn(frame["params"]["turn"]["id"].as_str().map(str::to_owned)),
        (None, Some("turn/completed")) => shared.set_turn(None),
        (None, Some("item/started")) if frame["params"]["item"]["type"] == "fileChange" => {
            let item = &frame["params"]["item"];
            if let Some(id) = item["id"].as_str() {
                let opened = Change { changes: item["changes"].clone(), ..Change::default() };
                shared.changes().entry(id.to_owned()).and_modify(|change| change.doubled = true).or_insert(opened);
            }
        }
        (None, Some("item/fileChange/patchUpdated")) => {
            let params = &frame["params"];
            let mut seen = shared.changes();
            if let Some(change) = params["itemId"].as_str().and_then(|id| seen.get_mut(id)) {
                change.changes = params["changes"].clone();
                change.revision += 1;
            }
        }
        _ => {}
    }
}

impl Live {
    /// Opens Codex's thread: its events start with `launched`, then its output as it comes, then
    /// `Exited` with its exit code once its output ends.
    pub(crate) async fn open(opening: Opening, piped: Piped, world: World) -> Result<Live, LaunchRefusal> {
        let Piped { mut group, input, output } = piped;
        let (events, heard) = mpsc::unbounded();
        let _ = events.unbounded_send(opening.launched);
        let (alive, mut dropped) = oneshot::channel::<()>();
        let shared = Arc::new(Shared::default());
        let input = Input::start(input);
        let Some(hook) = opening.plan.hook.clone() else {
            return Err(LaunchRefusal::Invalid("Codex is gated by its own asks, so every launch needs the hook that answers them".to_owned()));
        };
        let asks = Arc::new(Asks { world, hook, cwd: opening.plan.cwd.clone() });
        let (reading, answering) = (shared.clone(), input.clone());
        tokio::spawn(async move {
            let mut lines = BufReader::new(output).lines();
            loop {
                let line = tokio::select! {
                    _ = &mut dropped => return,
                    line = lines.next() => line,
                };
                let Some(Ok(line)) = line else { break };
                follow(&line, &reading, &answering, &asks);
                for event in translate(&line) {
                    let _ = events.unbounded_send(event);
                }
            }
            reading.gone.store(true, Ordering::SeqCst);
            reading.set_turn(None);
            reading.waiting().clear();
            let code = match group.wait().await {
                Exit::Code(code) => Some(code),
                Exit::Signal(_) | Exit::NotStarted(_) => None,
            };
            let _ = events.unbounded_send(ProgramEvent::Exited { code });
        });
        let mut live = Live { input, events: heard, shared, thread: String::new(), turn_facts: launch::turn_facts(&opening.plan), _alive: alive };
        let opened = |method: &str, answer: Result<Value, String>| answer.map_err(|why| LaunchRefusal::Missing(format!("Codex would not {method}: {why}")));
        opened("start", live.request("initialize", json!({ "clientInfo": { "name": "tend", "title": "Tend", "version": "0" }, "capabilities": {} })).await)?;
        live.input.send(&json!({ "method": "initialized" })).await.map_err(|error| LaunchRefusal::Missing(format!("Codex's input is closed: {error}")))?;
        if let Some(folder) = opening.skills {
            opened("take Tend's skills", live.request("skills/extraRoots/set", json!({ "extraRoots": [folder] })).await)?;
        }
        let config = opened("read its config", live.request("config/read", json!({ "cwd": opening.plan.cwd })).await)?;
        let (method, params) = launch::thread(&opening.plan, config["config"]["developer_instructions"].as_str());
        let thread = opened("open its thread", live.request(method, params).await)?;
        live.thread =
            thread["thread"]["id"].as_str().ok_or_else(|| LaunchRefusal::Missing(format!("Codex opened a thread it did not name: {thread}")))?.to_owned();
        Ok(live)
    }

    /// Sends a request and waits on its answer: the result, or why there is none.
    async fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.shared.next.fetch_add(1, Ordering::SeqCst) + 1;
        let (answer, answered) = oneshot::channel();
        self.shared.waiting().insert(id, answer);
        self.input.send(&json!({ "id": id, "method": method, "params": params })).await.map_err(|error| format!("its input is closed: {error}"))?;
        let frame = answered.await.map_err(|_| "it ended first".to_owned())?;
        match frame.get("error") {
            Some(error) => Err(error["message"].as_str().unwrap_or("no reason given").to_owned()),
            None => Ok(frame["result"].clone()),
        }
    }

    fn input_of(text: String) -> Value {
        json!([{ "type": "text", "text": text, "textElements": [] }])
    }
}

impl Running for Live {
    /// A prompt starts a turn between turns; mid-turn a steer goes into the running turn. Codex
    /// takes no queue or follow-up.
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        async move {
            if self.shared.gone.load(Ordering::SeqCst) {
                return Err(DeliveryFault::Gone);
            }
            if matches!(d.mode, Mode::Queue | Mode::FollowUp) {
                return Err(DeliveryFault::Unsupported(d.mode));
            }
            let running = self.shared.busy.swap(true, Ordering::SeqCst);
            match (d.mode, running, self.shared.turn()) {
                (Mode::Steer, true, Some(turn)) => {
                    let steer = json!({ "threadId": self.thread, "input": Live::input_of(d.text), "expectedTurnId": turn });
                    match self.request("turn/steer", steer).await {
                        Ok(_) => Ok(()),
                        Err(_) if self.shared.gone.load(Ordering::SeqCst) => Err(DeliveryFault::Gone),
                        Err(why) if self.shared.turn().as_ref() == Some(&turn) => Err(DeliveryFault::Refused(why)),
                        // The turn ended before Codex took the steer: the words go as the next prompt.
                        Err(_) => Err(DeliveryFault::Busy),
                    }
                }
                (_, true, _) => Err(DeliveryFault::Busy),
                (_, false, _) => {
                    let mut start = self.turn_facts.clone();
                    start["threadId"] = json!(self.thread);
                    start["input"] = Live::input_of(d.text);
                    match self.request("turn/start", start).await {
                        Ok(started) => {
                            if self.shared.busy.load(Ordering::SeqCst) && self.shared.turn().is_none() {
                                *self.shared.turn.lock().unwrap_or_else(PoisonError::into_inner) = started["turn"]["id"].as_str().map(str::to_owned);
                            }
                            Ok(())
                        }
                        Err(_) if self.shared.gone.load(Ordering::SeqCst) => Err(DeliveryFault::Gone),
                        Err(why) => {
                            self.shared.set_turn(None);
                            Err(DeliveryFault::Refused(why))
                        }
                    }
                }
            }
        }
        .boxed()
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        (&mut self.events).boxed()
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        async move {
            let Some(turn) = self.shared.turn() else { return Interrupt::NothingRunning };
            match self.request("turn/interrupt", json!({ "threadId": self.thread, "turnId": turn })).await {
                Ok(_) => Interrupt::Accepted,
                Err(why) => Interrupt::Refused(format!("Codex would not interrupt its turn: {why}")),
            }
        }
        .boxed()
    }
}
