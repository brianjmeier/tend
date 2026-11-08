//! Ogidoc on a Builder's own board. Ogidoc has a person and an agent take turns on one pseudocode
//! plan; here the Builder is the agent. `ogidoc.start` runs Ogidoc's server in the Builder's
//! checkout with this toolset's file-only bridge as its `--agent-cmd`, draws the plan on the
//! Builder's board and sets a monitor whose check, `ogidoc.sync`, follows the server: it redraws
//! the page when Ogidoc's state changes, keeps one ask open on the person's turn, puts the
//! Builder's answers on the person's comment threads, and hands the Builder each prompt Ogidoc
//! gives the bridge, once, as one message. The Builder writes only its turn, with `ogidoc.reply`.
//! Ogidoc keeps the plan file, checks each reply and commits each turn.

mod binding;
mod page;
mod server;
mod snapshot;
mod turns;

use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tend_sdk::wire::{AskOption, Question, Wait};
use tend_sdk::world::{Command, Exit};
use tend_sdk::{
    Answer, Ask, AskId, Asker, BoxFuture, Cx, Done, Hand, MonitorId, MonitorSpec, PageBody, PageId, Refusal, RefusalKind, RegionId, Schema, SessionId, Then,
    ThreadId, Tool, ToolId, Toolset, ToolsetId, When,
};

pub use turns::BRIDGE;

use crate::binding::{Binding, Link};
use crate::page::Standing;
use crate::server::{Fault, Server};
use crate::snapshot::Snapshot;
use crate::turns::{Turn, Turns};

const START: ToolId = ToolId::from_static("ogidoc.start");
const STOP: ToolId = ToolId::from_static("ogidoc.stop");
const SYNC: ToolId = ToolId::from_static("ogidoc.sync");
const REPLY: ToolId = ToolId::from_static("ogidoc.reply");
const HAND: ToolId = ToolId::from_static("ogidoc.hand");
const UNDO: ToolId = ToolId::from_static("ogidoc.undo");
const FINISH: ToolId = ToolId::from_static("ogidoc.finish");
const CHOOSE: ToolId = ToolId::from_static("ogidoc.choose");
const SETTLE: ToolId = ToolId::from_static("ogidoc.settle");
const COMMENT: ToolId = ToolId::from_static("ogidoc.comment");

/// The agent template's drawn region, which the plan fills.
const CARD: RegionId = RegionId::from_static("card");
const PAGE: PageId = PageId::from_static("ogidoc");
/// How often the follower checks the server.
const FOLLOW_EVERY: Duration = Duration::from_secs(3);
/// Checks in a row with no answer after which the server reads stopped.
pub const DOWN_AFTER: u32 = 5;
/// How long `ogidoc.hand` waits for Ogidoc's prompt before it says the prompt comes by mail.
const HAND_WAIT: Duration = Duration::from_secs(20);
const HAND_LOOK: Duration = Duration::from_millis(250);
const ANSWER_WITHIN: Duration = Duration::from_secs(24 * 60 * 60);
const STOPPED_WAKE: &str = "Your Ogidoc session stopped: its server no longer answers, and the page says so. `ogidoc.start` starts it again on the same page.";

/// Who Ogidoc's commits name as their author and committer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Author {
    pub name: String,
    pub email: String,
}

impl Author {
    /// Ogidoc's own name, for a machine whose git names no person.
    pub fn ogidoc() -> Author {
        Author { name: "Ogidoc".to_owned(), email: "ogidoc@tend.invalid".to_owned() }
    }
}

/// The toolset, its commits in Ogidoc's own name.
pub fn toolset() -> Toolset {
    toolset_by(Author::ogidoc())
}

/// The toolset, its commits in `author`'s name: the person's, as git's own config names them.
pub fn toolset_by(author: Author) -> Toolset {
    let tools = [Which::Start, Which::Stop, Which::Sync, Which::Reply, Which::Hand, Which::Undo, Which::Finish, Which::Choose, Which::Settle, Which::Comment];
    let author = Arc::new(author);
    Toolset {
        id: ToolsetId::from_static("ogidoc"),
        tools: tools.into_iter().map(|which| Arc::new(OgidocTool(which, author.clone())) as Arc<dyn Tool>).collect(),
        settings: Vec::new(),
        secrets: Vec::new(),
    }
}

#[derive(Clone, Copy)]
enum Which {
    Start,
    Stop,
    Sync,
    Reply,
    Hand,
    Undo,
    Finish,
    Choose,
    Settle,
    Comment,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StartInput {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    plan: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReplyInput {
    reply: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ChooseInput {
    choice: String,
    option: usize,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettleInput {
    choice: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CommentInput {
    thread: ThreadId,
    element: String,
    body: String,
}

fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

fn decode<T: DeserializeOwned>(input: Value) -> Result<T, Refusal> {
    serde_json::from_value(input).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))
}

fn schema(description: &str, properties: Value, required: &[&str]) -> Schema {
    Schema(json!({ "type": "object", "properties": properties, "required": required, "additionalProperties": false, "description": description }))
}

struct OgidocTool(Which, Arc<Author>);

impl Tool for OgidocTool {
    fn id(&self) -> ToolId {
        match self.0 {
            Which::Start => START,
            Which::Stop => STOP,
            Which::Sync => SYNC,
            Which::Reply => REPLY,
            Which::Hand => HAND,
            Which::Undo => UNDO,
            Which::Finish => FINISH,
            Which::Choose => CHOOSE,
            Which::Settle => SETTLE,
            Which::Comment => COMMENT,
        }
    }

    fn input(&self) -> Schema {
        let text = json!({ "type": "string" });
        match self.0 {
            Which::Start => schema(
                "Starts Ogidoc in your checkout and draws its plan on your board's card region, drawn for you. When the person hands Ogidoc a turn, its prompt comes to you as one message: take the turn yourself and answer with `ogidoc.reply`. On a stopped session it starts the same plan again.",
                json!({
                    "name": { "type": "string", "description": "The session's name; its plan is <name>.plan in your checkout. Leave out to open the plan that is there, else your checkout's folder name." },
                    "plan": { "type": "string", "description": "A first plan to write as <name>.plan, in Ogidoc's pseudocode. Leave out to open the plan that is there." },
                }),
                &[],
            ),
            Which::Stop => schema(
                "Stops your Ogidoc session: a prompt waiting on you is withdrawn. The plan, its commits and the page stay; `ogidoc.start` brings it back.",
                json!({}),
                &[],
            ),
            Which::Sync => schema(
                "Reads Ogidoc's server and brings your page, your ask and your comment threads up to date. Your follower runs it; you need not.",
                json!({}),
                &[],
            ),
            Which::Reply => schema(
                "Answers the Ogidoc prompt you were handed, once you have taken the turn in your checkout: Ogidoc checks it, commits the turn and redraws your page. One reply per prompt; end your turn after it.",
                json!({ "reply": { "type": "string", "description": "Your reply, as the prompt asks for it." } }),
                &["reply"],
            ),
            Which::Hand => schema(
                "Ends the person's turn when they hand it to you (their answer to your turn's ask, or their words): Ogidoc starts your turn and this answers its prompt.",
                json!({}),
                &[],
            ),
            Which::Undo => schema("Undoes the last turn when the person asks: Ogidoc reverts its commit and puts the plan back.", json!({}), &[]),
            Which::Finish => schema(
                "Removes a built plan and its files in one commit when the person asks; the code it built stays. Ogidoc refuses while anything is open or not built.",
                json!({}),
                &[],
            ),
            Which::Choose => schema(
                "Shows another option of a choice in the plan when the person asks.",
                json!({ "choice": { "type": "string", "description": "The choice's id, as the page shows it (c1)." }, "option": { "type": "integer", "minimum": 1, "description": "The option to show, counting from 1." } }),
                &["choice", "option"],
            ),
            Which::Settle => schema(
                "Keeps the option a choice shows now when the person asks; the other options go.",
                json!({ "choice": { "type": "string", "description": "The choice's id, as the page shows it (c1)." } }),
                &["choice"],
            ),
            Which::Comment => schema(
                "Brings a comment the person left on your Ogidoc page into Ogidoc: the first on a thread opens Ogidoc's thread on its line, later ones reply there. Your answers in Ogidoc come back on the person's thread. Give each thread its comment's message names.",
                json!({
                    "thread": { "type": "string", "description": "The thread's id, as the comment's message names it." },
                    "element": { "type": "string", "description": "The element it is on, as the message names it (#line-3)." },
                    "body": text,
                }),
                &["thread", "element", "body"],
            ),
        }
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            let ran = match own(cx) {
                Ok(session) => match self.0 {
                    Which::Start => match decode::<StartInput>(input) {
                        Ok(input) => start(cx, &session, &self.1, input).await,
                        Err(refused) => Err(refused),
                    },
                    Which::Stop => stop(cx, &session, &self.1).await,
                    Which::Sync => sync(cx, &session).await.map(|standing| Done::new("standing", standing)),
                    Which::Reply => match decode::<ReplyInput>(input) {
                        Ok(ReplyInput { reply: words }) => reply(cx, &session, &words).await,
                        Err(refused) => Err(refused),
                    },
                    Which::Hand => hand(cx, &session).await,
                    Which::Undo => moved(cx, &session, "/api/undo", &json!({}), |name| format!("Undid the last turn on {name}.")).await,
                    Which::Finish => moved(cx, &session, "/api/finish", &json!({}), |name| format!("Finished {name}: Ogidoc removed the built plan.")).await,
                    Which::Choose => match decode::<ChooseInput>(input) {
                        Ok(ChooseInput { choice, option }) if option >= 1 => {
                            let body = json!({ "choice": choice, "option": option - 1 });
                            moved(cx, &session, "/api/choose", &body, |_| format!("{choice} shows option {option}.")).await
                        }
                        Ok(_) => Err(refusal(RefusalKind::Invalid, "options count from 1")),
                        Err(refused) => Err(refused),
                    },
                    Which::Settle => match decode::<SettleInput>(input) {
                        Ok(SettleInput { choice }) => {
                            moved(cx, &session, "/api/settle", &json!({ "choice": choice }), |_| format!("Kept the option {choice} shows.")).await
                        }
                        Err(refused) => Err(refused),
                    },
                    Which::Comment => match decode::<CommentInput>(input) {
                        Ok(input) => comment(cx, &session, input).await,
                        Err(refused) => Err(refused),
                    },
                },
                Err(refused) => Err(refused),
            };
            ran.map_or_else(Answer::Refused, Answer::Done)
        })
    }

    fn ended<'a>(&'a self, cx: &'a Cx, session: &'a SessionId) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            if matches!(self.0, Which::Stop) {
                let_go(cx, session, &self.1).await;
            }
        })
    }
}

/// Once the session has left the roster: stops a server still running, withdraws a prompt left
/// waiting and forgets what was kept for the session. Its ask and its monitor ended with it.
async fn let_go(cx: &Cx, session: &SessionId, author: &Author) {
    let Some(held) = binding::load(cx.store(), session) else { return };
    if held.standing == Standing::Running {
        let ran = cx.world().processes.run(ogidoc(cx, session, author, &held.checkout, vec!["stop".to_owned(), held.name.clone()])).await;
        if !ran.succeeded() {
            tracing::warn!(session = %session, plan = %held.name, "Ogidoc did not stop the server of a session that ended");
        }
    }
    let turns = Turns::in_home(cx.world().files.as_ref(), &home_of(cx, session));
    if let Ok(Some(turn)) = turns.latest().await
        && turn.waits()
    {
        let _ = turns.withdraw(&turn.key).await;
    }
    let _ = binding::forget(cx.store(), session);
}

/// The session calling, which acts on its own Ogidoc session only.
fn own(cx: &Cx) -> Result<SessionId, Refusal> {
    match &cx.caller().who {
        Hand::Session(session) => Ok(session.clone()),
        _ => Err(refusal(RefusalKind::Denied, "Ogidoc runs on a Builder's own board: only a session calls it, for itself")),
    }
}

fn held(cx: &Cx, session: &SessionId) -> Result<Binding, Refusal> {
    binding::load(cx.store(), session).ok_or_else(|| refusal(RefusalKind::Invalid, "No Ogidoc session runs for you. Call `ogidoc.start` first."))
}

fn running(cx: &Cx, session: &SessionId) -> Result<Binding, Refusal> {
    let held = held(cx, session)?;
    match &held.standing {
        Standing::Running => Ok(held),
        Standing::Stopped { .. } => Err(refusal(RefusalKind::Invalid, format!("{} is stopped. Call `ogidoc.start` to start it again.", held.name))),
    }
}

fn callsign(cx: &Cx, session: &SessionId) -> String {
    cx.roster().get(session).map_or_else(|| session.to_string(), |entry| entry.callsign.clone())
}

fn io_refusal(what: &str, error: &std::io::Error) -> Refusal {
    refusal(RefusalKind::Unreachable, format!("{what}: {error}"))
}

/// A name Ogidoc takes from a checkout's folder: lowercase letters, digits, `.`, `_` and `-`.
fn name_of(checkout: &std::path::Path) -> String {
    let folder = checkout.file_name().and_then(|name| name.to_str()).unwrap_or_default().to_lowercase();
    let mut name = String::new();
    for c in folder.chars() {
        let keep = c.is_ascii_lowercase() || c.is_ascii_digit() || "._-".contains(c);
        match keep {
            true => name.push(c),
            false if !name.ends_with('-') => name.push('-'),
            false => {}
        }
    }
    let name: String = name.chars().take(40).collect();
    if plain(&name) { name } else { "plan".to_owned() }
}

/// A name that stays one file in the checkout and is never read as an option.
fn plain(name: &str) -> bool {
    name.len() <= 40
        && name.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "._-".contains(c))
        && !name.contains("..")
}

/// The session's name and port from what `ogidoc --detach` printed.
fn opened(said: &str) -> Option<(String, u16)> {
    let rest = &said[said.find("Ogidoc session ")? + "Ogidoc session ".len()..];
    let (name, rest) = rest.split_once(" is open at http://")?;
    let address = rest.split_whitespace().next()?;
    let port = address.rsplit_once(':')?.1.trim_end_matches('/').parse().ok()?;
    Some((name.to_owned(), port))
}

/// What Ogidoc's server, its git commits and the bridge need of the daemon's environment, and
/// nothing else: no key or token reaches what Ogidoc runs.
const PLAIN_ENV: [&str; 7] = ["PATH", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL"];

/// The git Ogidoc commits each turn with reads no system or global config, runs no hook or
/// fsmonitor of the checkout's and signs nothing; `author` names its commits.
fn git_env(author: &Author) -> [(&'static str, String); 14] {
    let plain = |value: &str| value.to_owned();
    [
        ("GIT_CONFIG_NOSYSTEM", plain("1")),
        ("GIT_CONFIG_GLOBAL", plain("/dev/null")),
        ("GIT_CONFIG_COUNT", plain("5")),
        ("GIT_CONFIG_KEY_0", plain("core.hooksPath")),
        ("GIT_CONFIG_VALUE_0", plain("/dev/null")),
        ("GIT_CONFIG_KEY_1", plain("core.fsmonitor")),
        ("GIT_CONFIG_VALUE_1", plain("false")),
        ("GIT_CONFIG_KEY_2", plain("commit.gpgSign")),
        ("GIT_CONFIG_VALUE_2", plain("false")),
        ("GIT_CONFIG_KEY_3", plain("user.name")),
        ("GIT_CONFIG_VALUE_3", author.name.clone()),
        ("GIT_CONFIG_KEY_4", plain("user.email")),
        ("GIT_CONFIG_VALUE_4", author.email.clone()),
        ("GIT_TERMINAL_PROMPT", plain("0")),
    ]
}

/// The home Ogidoc runs under for `session`: empty of the daemon's own config, and the same one
/// for every call, since Ogidoc keeps its sessions' registry there.
fn home_of(cx: &Cx, session: &SessionId) -> std::path::PathBuf {
    let tmp = cx.world().env.var("TMPDIR").filter(|tmp| !tmp.is_empty()).unwrap_or_else(|| "/tmp".to_owned());
    std::path::Path::new(&tmp).join("tend-ogidoc").join(session.as_str())
}

/// The `ogidoc` command in `checkout`, for `session`.
fn ogidoc(cx: &Cx, session: &SessionId, author: &Author, checkout: &std::path::Path, args: Vec<String>) -> Command {
    let env = &cx.world().env;
    let home = home_of(cx, session).display().to_string();
    let plain = PLAIN_ENV.iter().filter_map(|key| env.var(key).map(|value| (*key, value)));
    let command = plain.fold(Command::new("ogidoc", checkout).args(args), |command, (key, value)| command.env(key, value));
    git_env(author).into_iter().fold(command.env("HOME", home), |command, (key, value)| command.env(key, value))
}

fn last_lines(said: &str) -> String {
    let lines: Vec<&str> = said.trim().lines().collect();
    lines[lines.len().saturating_sub(5)..].join(" ")
}

async fn start(cx: &Cx, session: &SessionId, author: &Author, input: StartInput) -> Result<Done, Refusal> {
    let before = binding::load(cx.store(), session);
    if let Some(Binding { name, standing: Standing::Running, .. }) = &before {
        return Err(refusal(RefusalKind::Invalid, format!("Ogidoc already runs {name} for you, on your board. Call `ogidoc.stop` first.")));
    }
    let checkout = cx
        .roster()
        .get(session)
        .and_then(|entry| entry.worktree.clone())
        .ok_or_else(|| refusal(RefusalKind::Invalid, "Ogidoc starts in your checkout, and you hold none."))?;
    let named = input.name.map(|name| name.trim().to_owned()).filter(|name| !name.is_empty());
    if let Some(name) = &named
        && !plain(name)
    {
        return Err(refusal(
            RefusalKind::Invalid,
            format!("\"{name}\" is not a plan's name: lowercase letters, digits, `.`, `_` and `-`, starting with a letter or digit."),
        ));
    }
    let asked = match (&named, &input.plan, &before) {
        (Some(name), _, _) => Some(name.clone()),
        (None, Some(_), _) => Some(name_of(&checkout)),
        (None, None, Some(before)) => Some(before.name.clone()),
        (None, None, None) => None,
    };
    let files = cx.world().files.as_ref();
    if let (Some(plan), Some(name)) = (&input.plan, &asked) {
        let path = checkout.join(format!("{name}.plan"));
        if files.kind(&path).await.map_err(|error| io_refusal("Your checkout could not be read", &error))? != tend_sdk::world::FileKind::Missing {
            return Err(refusal(RefusalKind::Invalid, format!("{name}.plan is already in your checkout. Leave plan out to open it.")));
        }
        let text = if plan.ends_with('\n') { plan.clone() } else { format!("{plan}\n") };
        files.write_atomic(&path, text.into_bytes().into()).await.map_err(|error| io_refusal(&format!("{name}.plan could not be written"), &error))?;
    }
    let bridge = Turns::in_home(files, &home_of(cx, session)).bridge_command().await.map_err(|error| io_refusal("Ogidoc's home could not be made", &error))?;
    let mut args: Vec<String> = asked.into_iter().collect();
    args.extend(["--detach", "--port", "0", "--agent-cmd"].map(str::to_owned));
    args.push(bridge);
    let ran = cx.world().processes.run(ogidoc(cx, session, author, &checkout, args)).await;
    let said = format!("{}{}", String::from_utf8_lossy(&ran.stdout), String::from_utf8_lossy(&ran.stderr));
    if let Exit::NotStarted(why) = &ran.exit {
        return Err(refusal(RefusalKind::Unreachable, format!("The ogidoc command did not run ({why}). Install it on this machine: npm install -g ogidoc")));
    }
    let (name, port) = match (ran.succeeded(), opened(&said)) {
        (true, Some(opened)) => opened,
        _ => return Err(refusal(RefusalKind::Unreachable, format!("Ogidoc did not start in your checkout: {}", last_lines(&said)))),
    };
    let same = before.filter(|before| before.name == name);
    let monitor = match same.as_ref().and_then(|before| before.monitor.clone()) {
        Some(monitor) => Some(monitor),
        None => follow(cx, session).await?,
    };
    let binding = Binding {
        name: name.clone(),
        checkout,
        port,
        standing: Standing::Running,
        failures: 0,
        drawn: None,
        handed: same.as_ref().and_then(|before| before.handed.clone()),
        replied: same.as_ref().and_then(|before| before.replied.clone()),
        ask: same.as_ref().and_then(|before| before.ask.clone()),
        monitor,
        links: same.map(|before| before.links).unwrap_or_default(),
    };
    binding::put(cx.store(), session, &binding)?;
    sync(cx, session).await?;
    Ok(Done::new("started", name.clone()).with("port", port).with(
        "text",
        format!("Ogidoc runs {name} in your checkout; its plan is on your board. When the person hands you a turn, its prompt comes to you as one message."),
    ))
}

/// Sets the monitor that follows the server for `session`, waking it only when the server stops.
async fn follow(cx: &Cx, session: &SessionId) -> Result<Option<String>, Refusal> {
    let spec = MonitorSpec {
        when: When::Check { every: FOLLOW_EVERY, tool: SYNC, input: json!({}) },
        then: Then::Wake { to: session.clone(), body: STOPPED_WAKE.to_owned() },
    };
    match cx.monitor(spec).await {
        Answer::Done(done) => Ok(done.fields().get("monitor").and_then(Value::as_str).map(str::to_owned)),
        Answer::Refused(refused) => Err(refused),
        Answer::Queued(waits) => Err(refusal(RefusalKind::Unreachable, format!("Ogidoc's follower could not be set: {}", waits.waits_for))),
    }
}

async fn stop(cx: &Cx, session: &SessionId, author: &Author) -> Result<Done, Refusal> {
    let held = held(cx, session)?;
    let turns = Turns::in_home(cx.world().files.as_ref(), &home_of(cx, session));
    let waiting = turns.latest().await.map_err(|error| io_refusal("The turns could not be read", &error))?.filter(Turn::waits);
    if let Some(turn) = &waiting {
        turns.withdraw(&turn.key).await.map_err(|error| io_refusal("The waiting prompt could not be withdrawn", &error))?;
    }
    if held.standing == Standing::Running {
        let ran = cx.world().processes.run(ogidoc(cx, session, author, &held.checkout, vec!["stop".to_owned(), held.name.clone()])).await;
        if !ran.succeeded() {
            let said = format!("{}{}", String::from_utf8_lossy(&ran.stdout), String::from_utf8_lossy(&ran.stderr));
            return Err(refusal(RefusalKind::Unreachable, format!("Ogidoc did not stop {}: {}", held.name, last_lines(&said))));
        }
    }
    if let Some(monitor) = &held.monitor
        && let Ok(monitor) = MonitorId::parse(monitor)
    {
        let _ = cx.unmonitor(&monitor).await;
    }
    withdraw_ask(cx, session, &held, "Ogidoc stopped.").await;
    binding::change(cx.store(), session, |binding| {
        binding.standing = Standing::Stopped { reason: "Stopped from Tend.".to_owned() };
        binding.monitor = None;
    })?;
    sync(cx, session).await?;
    let withdrew = waiting.map_or_else(String::new, |turn| format!(", withdrawing its prompt {}", turn.number));
    Ok(Done::new("stopped", held.name.clone()).with("text", format!("Stopped {}{withdrew}. Its plan and page stay; `ogidoc.start` brings it back.", held.name)))
}

async fn withdraw_ask(cx: &Cx, session: &SessionId, held: &Binding, why: &str) {
    let Some(ask) = held.ask.as_deref().and_then(|ask| AskId::parse(ask).ok()) else { return };
    let _ = cx.withdraw(&ask, why.to_owned()).await;
    let _ = binding::change(cx.store(), session, |binding| binding.ask = None);
}

/// The follower's pass: reads the server, and brings the page, the ask, the comment threads and
/// the hand-off up to date. Answers whether the server runs, which the monitor wakes on when it
/// changes.
async fn sync(cx: &Cx, session: &SessionId) -> Result<&'static str, Refusal> {
    let Some(held) = binding::load(cx.store(), session) else { return Ok("none") };
    let callsign = callsign(cx, session);
    if held.standing == Standing::Running {
        match Server::at(cx.world().http.as_ref(), held.port, &held.name).state().await {
            Ok(snapshot) => return follow_running(cx, session, held, &snapshot, &callsign).await.map(|()| "running"),
            Err(_) => {
                let down = binding::change(cx.store(), session, |binding| {
                    binding.failures += 1;
                    if binding.failures >= DOWN_AFTER {
                        binding.standing = Standing::Stopped { reason: "Its server stopped answering.".to_owned() };
                    }
                    binding.standing != Standing::Running
                })?;
                if down != Some(true) {
                    return Ok("running");
                }
            }
        }
    }
    let held = held_now(cx, session, held);
    withdraw_ask(cx, session, &held, "Ogidoc stopped.").await;
    draw(cx, session, &held, &page::html(&last_known(&held), &held.standing, &callsign)).await?;
    Ok("stopped")
}

fn held_now(cx: &Cx, session: &SessionId, held: Binding) -> Binding {
    binding::load(cx.store(), session).unwrap_or(held)
}

async fn follow_running(cx: &Cx, session: &SessionId, held: Binding, snapshot: &Snapshot, callsign: &str) -> Result<(), Refusal> {
    binding::change(cx.store(), session, |binding| binding.failures = 0)?;
    mirror(cx, session, &held, snapshot).await?;
    ask_on_turn(cx, session, &held, snapshot, callsign).await?;
    let held = held_now(cx, session, held);
    draw(cx, session, &held, &page::html(snapshot, &held.standing, callsign)).await?;
    hand_over(cx, session, &held).await
}

/// What the page shows of a session whose server no longer answers: its name and plan.
fn last_known(held: &Binding) -> Snapshot {
    Snapshot {
        name: held.name.clone(),
        plan_path: format!("{}.plan", held.name),
        turn: 0,
        lines: Vec::new(),
        boxes: Vec::new(),
        threads: Vec::new(),
        choices: Vec::new(),
        last: None,
        working: false,
        activity: Vec::new(),
        can_undo: false,
        done: false,
        finished: false,
    }
}

/// Draws `html` on the Builder's card region when it differs from what was drawn last.
async fn draw(cx: &Cx, session: &SessionId, held: &Binding, html: &str) -> Result<(), Refusal> {
    if held.drawn.as_deref() == Some(html) {
        return Ok(());
    }
    match cx.page(CARD, PAGE, PageBody::Html(html.to_owned())).await {
        Answer::Refused(refused) => Err(refused),
        _ => binding::change(cx.store(), session, |binding| binding.drawn = Some(html.to_owned())).map(drop),
    }
}

/// Puts what the Builder said in Ogidoc on the person's board threads, and resolves a thread
/// Ogidoc resolved.
async fn mirror(cx: &Cx, session: &SessionId, held: &Binding, snapshot: &Snapshot) -> Result<(), Refusal> {
    for link in &held.links {
        let Some(thread) = snapshot.threads.iter().find(|thread| thread.id == link.ogidoc) else { continue };
        let Ok(tend) = ThreadId::parse(&link.thread) else { continue };
        let said: Vec<&str> = thread.agent_said().collect();
        for words in said.iter().skip(link.mirrored) {
            if let Answer::Refused(refused) = cx.reply(tend.clone(), (*words).to_owned()).await {
                return Err(refused);
            }
        }
        let resolve = thread.resolved && !link.resolved;
        if resolve && let Answer::Refused(refused) = cx.resolve(tend.clone()).await {
            return Err(refused);
        }
        let (count, ogidoc) = (said.len(), link.ogidoc.clone());
        binding::change(cx.store(), session, |binding| {
            if let Some(kept) = binding.links.iter_mut().find(|kept| kept.ogidoc == ogidoc) {
                kept.mirrored = kept.mirrored.max(count);
                kept.resolved |= resolve;
            }
        })?;
    }
    Ok(())
}

/// Keeps one ask open while it is the person's turn, and none while the Builder takes one.
async fn ask_on_turn(cx: &Cx, session: &SessionId, held: &Binding, snapshot: &Snapshot, callsign: &str) -> Result<(), Refusal> {
    match (snapshot.persons_turn(), &held.ask) {
        (true, None) => {
            let id = AskId::parse(format!("ask-{}", cx.world().ids.mint())).map_err(|error| refusal(RefusalKind::Invalid, format!("{error:?}")))?;
            let now = cx.world().clock.wall();
            let answer_by = now.checked_add(ANSWER_WITHIN).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))?;
            let option = AskOption {
                label: "Hand it over".to_owned(),
                consequence: format!("{callsign} takes turn {} in its checkout, and Ogidoc commits it.", snapshot.turn),
                lean: true,
                whole: None,
            };
            let ask = Ask::choice(
                id.clone(),
                Asker::Session(session.clone()),
                format!("Turn {} on {}. Comment on the plan's lines first; your comments go into the turn.", snapshot.turn, snapshot.name),
                vec![Question { question: format!("Hand the turn to {callsign}?"), options: vec![option] }],
                Wait::Blocks,
                now,
                answer_by,
            );
            if let Answer::Refused(refused) = cx.ask(ask).await {
                return Err(refused);
            }
            binding::change(cx.store(), session, |binding| binding.ask = Some(id.to_string())).map(drop)
        }
        (false, Some(_)) => {
            withdraw_ask(cx, session, held, "The turn is taken.").await;
            Ok(())
        }
        _ => Ok(()),
    }
}

fn handover(turn: &Turn, name: &str) -> String {
    format!(
        "{}\n\n---\nThis is Ogidoc's prompt {} on {name}. Take this turn in your checkout, then call `ogidoc.reply` with the reply the prompt asks for, and end your turn. Ogidoc commits the turn and redraws your page.",
        turn.prompt.trim_end(),
        turn.number
    )
}

/// The newest prompt that waits and was never handed over, marked handed: at most one caller takes it.
async fn take_prompt(cx: &Cx, session: &SessionId) -> Result<Option<Turn>, Refusal> {
    let turns = Turns::in_home(cx.world().files.as_ref(), &home_of(cx, session));
    let Some(turn) = turns.latest().await.map_err(|error| io_refusal("The turns could not be read", &error))?.filter(Turn::waits) else { return Ok(None) };
    let key = turn.key.clone();
    let taken = binding::change(cx.store(), session, |binding| match binding.handed.as_deref() == Some(key.as_str()) {
        true => false,
        false => {
            binding.handed = Some(key.clone());
            true
        }
    })?;
    Ok(taken.filter(|taken| *taken).map(|_| turn))
}

/// Mails the Builder a prompt that waits for it, once.
async fn hand_over(cx: &Cx, session: &SessionId, held: &Binding) -> Result<(), Refusal> {
    let Some(turn) = take_prompt(cx, session).await? else { return Ok(()) };
    match cx.mail(session.clone(), handover(&turn, &held.name)).await {
        Answer::Refused(refused) => {
            let _ = binding::change(cx.store(), session, |binding| binding.handed = None);
            Err(refused)
        }
        _ => Ok(()),
    }
}

async fn reply(cx: &Cx, session: &SessionId, words: &str) -> Result<Done, Refusal> {
    let held = held(cx, session)?;
    if words.trim().is_empty() {
        return Err(refusal(RefusalKind::Invalid, "Give the reply Ogidoc's prompt asks for; it cannot be empty."));
    }
    let turns = Turns::in_home(cx.world().files.as_ref(), &home_of(cx, session));
    let turn = turns
        .latest()
        .await
        .map_err(|error| io_refusal("The turns could not be read", &error))?
        .ok_or_else(|| refusal(RefusalKind::Invalid, format!("No Ogidoc prompt on {} waits on you.", held.name)))?;
    if turn.withdrawn {
        return Err(refusal(RefusalKind::Gone, format!("Ogidoc's prompt {} on {} was withdrawn, so your reply is not used.", turn.number, held.name)));
    }
    let key = turn.key.clone();
    let first = binding::change(cx.store(), session, |binding| match binding.replied.as_deref() == Some(key.as_str()) {
        true => false,
        false => {
            binding.replied = Some(key.clone());
            true
        }
    })?;
    if turn.replied || first != Some(true) {
        return Err(refusal(RefusalKind::Invalid, format!("Ogidoc's prompt {} on {} already has your reply.", turn.number, held.name)));
    }
    turns.reply(&turn.key, words).await.map_err(|error| io_refusal("Your reply could not be written", &error))?;
    Ok(Done::new("replied", turn.number)
        .with("text", format!("Ogidoc has your reply to prompt {}: it commits the turn and redraws your page. End your turn now.", turn.number)))
}

/// The session's own server, and its state now: a move is posted only to the server that answers
/// for the session.
async fn ours<'a>(cx: &'a Cx, held: &'a Binding) -> Result<(Server<'a>, Snapshot), Refusal> {
    let server = Server::at(cx.world().http.as_ref(), held.port, &held.name);
    let snapshot = server.state().await.map_err(refused_by_ogidoc)?;
    Ok((server, snapshot))
}

async fn hand(cx: &Cx, session: &SessionId) -> Result<Done, Refusal> {
    let held = running(cx, session)?;
    let (server, _) = ours(cx, &held).await?;
    match server.post("/api/pass", &json!({})).await {
        Ok(()) => {}
        Err(Fault::Refused { status: 409, .. }) => return Err(refusal(RefusalKind::Invalid, "Your turn on Ogidoc already runs: its prompt is with you.")),
        Err(fault) => return Err(refused_by_ogidoc(fault)),
    }
    withdraw_ask(cx, session, &held, "The turn is taken.").await;
    let world = cx.world();
    let until = world.clock.now() + HAND_WAIT;
    loop {
        if let Some(turn) = take_prompt(cx, session).await? {
            return Ok(Done::new("prompt", handover(&turn, &held.name)).with("turn", turn.number));
        }
        if world.clock.now() >= until {
            return Ok(Done::new("handed", held.name.clone()).with("text", "Ogidoc has not given its prompt yet; it comes to you as one message."));
        }
        world.timers.sleep_until(world.clock.now() + HAND_LOOK).await;
    }
}

fn refused_by_ogidoc(fault: Fault) -> Refusal {
    match fault {
        Fault::Down(why) => refusal(RefusalKind::Unreachable, why),
        Fault::Refused { error, .. } => refusal(RefusalKind::Invalid, format!("Ogidoc refused: {error}")),
    }
}

/// Posts one of the person's moves to Ogidoc, then redraws the page.
async fn moved(cx: &Cx, session: &SessionId, path: &str, body: &Value, done: impl FnOnce(&str) -> String) -> Result<Done, Refusal> {
    let held = running(cx, session)?;
    let (server, _) = ours(cx, &held).await?;
    server.post(path, body).await.map_err(refused_by_ogidoc)?;
    sync(cx, session).await?;
    Ok(Done::new("text", done(&held.name)))
}

async fn comment(cx: &Cx, session: &SessionId, input: CommentInput) -> Result<Done, Refusal> {
    let CommentInput { thread, element, body } = input;
    let held = running(cx, session)?;
    let (server, snapshot) = ours(cx, &held).await?;
    let refused = |fault: Fault| refusal(RefusalKind::Invalid, format!("Ogidoc refused this comment: {}", fault.words()));
    if let Some(link) = held.links.iter().find(|link| link.thread == thread.as_str()) {
        server.post("/api/reply", &json!({ "thread": link.ogidoc, "text": body })).await.map_err(refused)?;
        return Ok(Done::new("replied", link.ogidoc.clone()));
    }
    let (line, prefix) = page::pin_of(&element, &snapshot);
    let text = format!("{prefix}{}", body.trim());
    server.post("/api/comment", &json!({ "line": line, "text": text })).await.map_err(refused)?;
    let after = server.state().await.map_err(refused)?;
    let linked: Vec<&str> = held.links.iter().map(|link| link.ogidoc.as_str()).collect();
    let opened = after
        .threads
        .iter()
        .rev()
        .find(|candidate| {
            !linked.contains(&candidate.id.as_str()) && candidate.line == line && candidate.messages.first().is_some_and(|first| first.text == text)
        })
        .map(|opened| opened.id.clone())
        .ok_or_else(|| refusal(RefusalKind::Unreachable, "Ogidoc took the comment but shows no thread for it."))?;
    let link = Link { thread: thread.to_string(), ogidoc: opened.clone(), mirrored: 0, resolved: false };
    binding::change(cx.store(), session, |binding| binding.links.push(link.clone()))?;
    Ok(Done::new("opened", opened).with("line", line + 1))
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches, no_input};

    use super::{ChooseInput, CommentInput, ReplyInput, SettleInput, StartInput, opened, toolset};

    #[test]
    fn every_ogidoc_tool_declares_the_input_it_decodes() {
        let inputs = [
            ("ogidoc.start", input::<StartInput>()),
            ("ogidoc.stop", no_input()),
            ("ogidoc.sync", no_input()),
            ("ogidoc.reply", input::<ReplyInput>()),
            ("ogidoc.hand", no_input()),
            ("ogidoc.undo", no_input()),
            ("ogidoc.finish", no_input()),
            ("ogidoc.choose", input::<ChooseInput>()),
            ("ogidoc.settle", input::<SettleInput>()),
            ("ogidoc.comment", input::<CommentInput>()),
        ];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }

    #[test]
    fn the_name_and_port_come_from_what_a_detached_start_prints() {
        assert_eq!(opened("Starting…\nOgidoc session greet is open at http://127.0.0.1:4811\n"), Some(("greet".to_owned(), 4811)));
        assert_eq!(opened("ogidoc: no plan here"), None);
    }
}
