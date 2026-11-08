//! The verbs scenarios speak. The person's are today's procedures, called as the app calls them. A
//! handover composes a newcomer through the scenario's harness. An agent's own calls (tools, mail,
//! asks) go to the MCP endpoint as its session, with the credential its launch carries. The cancel
//! table's hooks hold in the test scarves the harness compiles in.

use std::fmt::Display;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::json;
use tend_client::{Client, McpPosted};
use tend_programs::LaunchPlan;
use tend_wire::Procedure;
use tend_wire::r#gen::types::{ConversationPart, ConversationTranscriptRow, SessionsTranscriptAnswer};
use tend_wire::r#gen::{logs, sessions, stations, types};
use tend_wire::next::{
    ActionId, Answer, BoardOf, BoardsPages, CommentsResolve, CommentsSend, CommentsThreads, Condition, HoldingsOf, Letter, NewComment, PageId, RunLine, RunOf,
    RunsCancel, RunsList, ScarfId, Sending, SessionId, SessionsHoldings, Subject, TendiesList, TendiesPress, TendiesStart, TendyPress, TendyStart, Thread,
    ThreadId, ThreadOf, Waits, WorkflowRun, WorkflowsRun,
};
use tend_world::{Bytes, Exit, Files, Output, Script};

use crate::{Daemons, PROGRAM};

fn refused(procedure: &str, error: impl Display) -> ! {
    panic!("{procedure}: {error}")
}

/// The station a scenario's sessions start on.
pub const BUILDER: &str = "builder";

/// The report page: one element, `#total`, showing 42.
pub const REPORT: &str = r#"<p id="total">42</p>"#;

/// `s`'s agent draws the report page on its board's card (`board.page`).
pub async fn draw_report(d: &Daemons<'_>, s: &SessionId) -> Answer {
    call_with(d, s, "board_page", json!({ "region": "card", "page": "report", "html": REPORT })).await
}

/// `s`'s agent replies `body` on `thread` (`board.reply`).
pub async fn reply(d: &Daemons<'_>, s: &SessionId, thread: &ThreadId, body: &str) -> Answer {
    call_with(d, s, "board_reply", json!({ "thread": thread.as_str(), "body": body })).await
}

/// The pages `s` drew, by their ids, as the person's app reads them.
pub async fn pages(person: &Client, s: &SessionId) -> Vec<String> {
    let board = BoardOf { board: Subject::Agent(s.clone()) };
    let pages = person.call::<BoardsPages>(&board).await.unwrap_or_else(|error| refused("boards.pages", error));
    pages.into_keys().map(|page| page.to_string()).collect()
}

/// The person's Send: one comment, `body`, on the element `element` of `s`'s page `page`, which
/// showed `quote`.
pub async fn comment(person: &Client, s: &SessionId, page: &str, element: &str, quote: &str, body: &str) {
    let page = PageId::parse(page).unwrap_or_else(|error| refused("comments.send", error));
    let comment = NewComment { page, element: element.to_owned(), quote: quote.to_owned(), body: body.to_owned(), mark: None };
    let sending = Sending { letter: Letter::Comments { to: s.clone(), comments: vec![comment] } };
    person.call::<CommentsSend>(&sending).await.unwrap_or_else(|error| refused("comments.send", error));
}

/// The threads on `s`'s pages, resolved ones among them.
pub async fn threads(person: &Client, s: &SessionId) -> Vec<Thread> {
    let board = BoardOf { board: Subject::Agent(s.clone()) };
    person.call::<CommentsThreads>(&board).await.unwrap_or_else(|error| refused("comments.threads", error))
}

/// The person resolves `thread`.
pub async fn resolve(person: &Client, thread: &ThreadId) {
    person.call::<CommentsResolve>(&ThreadOf { thread: thread.clone() }).await.unwrap_or_else(|error| refused("comments.resolve", error));
}

/// A session on a conversation that stays alive, with no first prompt.
pub async fn spawn(person: &Client, name: &str) -> SessionId {
    spawn_on(person, BUILDER, name).await
}

/// A session held by `station`, with no first prompt.
pub async fn spawn_on(person: &Client, station: &str, name: &str) -> SessionId {
    spawn_with(person, station, name, None).await
}

/// A session whose first prompt is its station's `brief`.
pub async fn briefed(person: &Client, name: &str, brief: &str) -> SessionId {
    spawn_with(person, BUILDER, name, Some(brief.to_owned())).await
}

async fn spawn_with(person: &Client, station: &str, name: &str, prompt: Option<String>) -> SessionId {
    let answer = person.call::<sessions::Spawn>(&spawn_input(station, name, prompt)).await.unwrap_or_else(|error| refused("sessions.spawn", error));
    answer.id.parse().unwrap_or_else(|error| refused("sessions.spawn", error))
}

/// The person adds `machine`, reached at the ssh host `host`, in Home's settings.
pub async fn link(person: &Client, machine: &str, host: &str) {
    configure(person, "machines", "linked", json!({ machine: host })).await;
}

/// A session held by the builder station on `machine`, one the person's daemon links to, with no
/// first prompt.
pub async fn spawn_there(person: &Client, machine: &str, name: &str) -> SessionId {
    let on = tend_wire::next::SpawnOn {
        machine: machine.to_owned(),
        garden: tend_wire::next::GardenId::from_static("home"),
        spawn: spawn_input(BUILDER, name, None),
    };
    let answer = person.call::<tend_wire::next::SessionsSpawnOn>(&on).await.unwrap_or_else(|error| refused("sessions.spawnOn", error));
    answer.id.parse().unwrap_or_else(|error| refused("sessions.spawnOn", error))
}

fn spawn_input(station: &str, name: &str, prompt: Option<String>) -> types::SessionsSpawnInput {
    let conversation = types::SessionsSpawnInputConversation {
        prompt,
        program: Some(PROGRAM.to_owned()),
        cwd: None,
        env: None,
        skills: None,
        model: None,
        thinking_level: None,
        seat: None,
        account: None,
        keep_alive: true,
    };
    types::SessionsSpawnInput {
        station_id: station.to_owned(),
        display_name: name.to_owned(),
        subtitle: None,
        refs: None,
        launch: None,
        conversation: Some(conversation),
        resting: None,
        link: None,
        parent: None,
        unlisted: None,
    }
}

/// The person's own words, queued behind a running turn.
pub async fn prompt(person: &Client, s: &SessionId, words: &str) {
    say(person, s, words, types::SessionsPromptInputDelivery::Queue).await;
}

/// The person's words, into the turn that runs.
pub async fn steer(person: &Client, s: &SessionId, words: &str) {
    say(person, s, words, types::SessionsPromptInputDelivery::Steer).await;
}

async fn say(person: &Client, s: &SessionId, words: &str, delivery: types::SessionsPromptInputDelivery) {
    let input = types::SessionsPromptInput {
        id: s.to_string(),
        message: words.to_owned(),
        attachments: None,
        delivery,
        recall: None,
        request_id: None,
        expected_input_revision: None,
    };
    person.call::<sessions::Prompt>(&input).await.unwrap_or_else(|error| refused("sessions.prompt", error));
}

/// The person's Stop.
pub async fn stop(person: &Client, s: &SessionId) {
    person.call::<sessions::Abort>(&types::SessionsAbortInput { id: s.to_string() }).await.unwrap_or_else(|error| refused("sessions.abort", error));
}

/// Parks until `s` reaches `state`.
pub async fn until(person: &Client, s: &SessionId, state: types::SessionsAwaitInputSessionUntil) {
    let session = types::SessionsAwaitInputSession { id: s.to_string(), until: state };
    let input = types::SessionsAwaitInput { message: None, session: Some(session), timeout_ms: None };
    person.call::<sessions::Await>(&input).await.unwrap_or_else(|error| refused("sessions.await", error));
}

/// Every open ask the person's daemon collects, with the session that raised it.
pub async fn open_asks(person: &Client) -> Vec<(String, types::SessionAsk)> {
    let answer = person.call::<sessions::OpenAsks>(&types::NoInput {}).await.unwrap_or_else(|error| refused("sessions.openAsks", error));
    answer.hosts.into_iter().flat_map(|host| host.sessions).flat_map(|session| session.asks.into_iter().map(move |ask| (session.id.clone(), ask))).collect()
}

/// The person's answer from a board's ask card.
pub async fn answer(person: &Client, s: &SessionId, ask: &str, value: &str) {
    let source = types::SessionsAnswerAskInputSource { kind: types::SessionsAnswerAskInputSourceKind::Widget, board: None, revision: None };
    let input = types::SessionsAnswerAskInput { id: s.to_string(), ask: ask.to_owned(), values: vec![value.to_owned()], source };
    person.call::<sessions::AnswerAsk>(&input).await.unwrap_or_else(|error| refused("sessions.answerAsk", error));
}

/// Ends `s`: everything its record owns is freed in this one call.
pub async fn end(person: &Client, s: &SessionId) {
    person.call::<sessions::Delete>(&types::SessionsAbortInput { id: s.to_string() }).await.unwrap_or_else(|error| refused("sessions.delete", error));
}

/// The person moves `s` to `station`.
pub async fn move_to(person: &Client, s: &SessionId, station: &str) {
    let input = types::SessionsMoveInput { id: s.to_string(), station_id: station.to_owned() };
    person.call::<sessions::Move>(&input).await.unwrap_or_else(|error| refused("sessions.move", error));
}

pub async fn rest(person: &Client, s: &SessionId) {
    person.call::<sessions::Rest>(&types::SessionsRestInput { id: s.to_string() }).await.unwrap_or_else(|error| refused("sessions.rest", error));
}

/// Revives a resting `s` on the conversation it had.
pub async fn revive(person: &Client, s: &SessionId) {
    let input = types::SessionsReviveInput { id: s.to_string(), then: types::SessionsReviveInputThen::Continue, expected_input_revision: None, refresh: None };
    person.call::<sessions::Revive>(&input).await.unwrap_or_else(|error| refused("sessions.revive", error));
}

/// Every log group the person's daemon collects.
pub async fn log_groups(person: &Client) -> Vec<types::LogGroup> {
    let answer = person.call::<logs::Groups>(&types::NoInput {}).await.unwrap_or_else(|error| refused("logs.groups", error));
    answer.hosts.into_iter().flat_map(|host| host.groups).collect()
}

/// The conversation's status and its rows, with their previews.
pub async fn transcript(person: &Client, s: &SessionId) -> SessionsTranscriptAnswer {
    let input = types::SessionsTranscriptInput { id: s.to_string(), read: None, cursor: None, content_id: None, offset: None };
    person.call::<sessions::Transcript>(&input).await.unwrap_or_else(|error| refused("sessions.transcript", error))
}

/// The transcript's rows whose words or notes say `words`.
pub fn saying<'t>(transcript: &'t SessionsTranscriptAnswer, words: &str) -> impl Iterator<Item = &'t ConversationTranscriptRow> {
    let says = move |part: &ConversationPart| matches!(part, ConversationPart::Text { text } | ConversationPart::Note { text, .. } if text.contains(words));
    transcript.items.iter().flatten().filter(move |row| row.item.parts.iter().any(says))
}

/// How many of the transcript's rows say `words`.
pub fn mentions(transcript: &SessionsTranscriptAnswer, words: &str) -> usize {
    saying(transcript, words).count()
}

/// Every turn daemon `at` plays from here holds at its first command, until `commands_run`: the
/// command waits on its hook, scripted to run on.
pub fn commands_hold(d: &Daemons<'_>, at: usize) {
    d.world(at).processes.script(hook(d, at), Script::Runs);
}

/// The commands daemon `at`'s turns hold at run now, and every later one at once: the hook lets each
/// run.
pub fn commands_run(d: &Daemons<'_>, at: usize) {
    d.world(at).processes.script(hook(d, at), Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
}

/// The hook daemon `at`'s launches ask before each command.
fn hook(d: &Daemons<'_>, at: usize) -> PathBuf {
    d.program(at)
        .launches()
        .into_iter()
        .find_map(|plan| plan.hook)
        .map(|hook| hook.command)
        .unwrap_or_else(|| panic!("daemon {at} launched nothing with a hook"))
}

/// How many board fills and given files the daemon still holds for `s`.
pub async fn holdings(person: &Client, s: &SessionId) -> usize {
    let held = person.call::<SessionsHoldings>(&HoldingsOf { session: s.clone() }).await.unwrap_or_else(|error| refused("sessions.holdings", error));
    usize::try_from(held.fills + held.files).unwrap_or(usize::MAX)
}

/// The person chooses, in Home's settings, `value` for the setting `name` of `station`'s scarf.
pub async fn configure(person: &Client, station: &str, name: &str, value: serde_json::Value) {
    let input = types::StationsConfigureInput { name: station.to_owned(), values: [(name.to_owned(), value)].into() };
    person.call::<stations::Configure>(&input).await.unwrap_or_else(|error| refused("stations.configure", error));
}

/// `from`'s agent mails `to`, and hears the daemon's answer.
pub async fn mail(d: &Daemons<'_>, from: &SessionId, to: &SessionId, words: &str) -> Answer {
    call_with(d, from, "messages_mail", json!({ "to": to.as_str(), "body": words })).await
}

/// `from`'s agent asks the person `question`; answers the ask's id.
pub async fn raise_ask(d: &Daemons<'_>, from: &SessionId, question: &str) -> String {
    let asked = json!({ "context": question, "questions": [{ "question": question, "options": [] }], "wait": "blocks" });
    match call_with(d, from, "messages_ask", asked).await {
        Answer::Queued(Condition { on: Waits::Ask(ask), .. }) => ask.to_string(),
        answer => panic!("the ask does not wait on the person: {answer:?}"),
    }
}

/// The tools `s`'s program is served now, by name, as its MCP client lists them.
pub async fn tools(d: &Daemons<'_>, s: &SessionId) -> Vec<String> {
    let listed = mcp(&as_agent(&launch_of(d, s)), json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" })).await;
    listed["result"]["tools"].as_array().into_iter().flatten().filter_map(|tool| tool["name"].as_str().map(str::to_owned)).collect()
}

/// `s`'s agent calls `tool` with no input, and hears the daemon's answer.
pub async fn call(d: &Daemons<'_>, s: &SessionId, tool: &str) -> Answer {
    call_with(d, s, tool, json!({})).await
}

/// The MCP message calling `tool` with `arguments`.
fn tools_call(tool: &str, arguments: serde_json::Value) -> serde_json::Value {
    json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": tool, "arguments": arguments } })
}

/// `s`'s agent calls `tool` with `arguments`, and hears the daemon's answer.
async fn call_with(d: &Daemons<'_>, s: &SessionId, tool: &str, arguments: serde_json::Value) -> Answer {
    let answer = mcp(&as_agent(&launch_of(d, s)), tools_call(tool, arguments)).await;
    serde_json::from_value(answer["result"]["structuredContent"].clone()).unwrap_or_else(|error| panic!("{tool}'s answer is not an Answer: {answer}: {error}"))
}

/// The launch of `s` on whichever daemon launched it: the one whose conversation's folder is named
/// for it.
fn launch_of(d: &Daemons<'_>, s: &SessionId) -> LaunchPlan {
    let launched: Vec<LaunchPlan> = d.daemons.iter().flat_map(|daemon| daemon.on.program.launches()).collect();
    launched.iter().find(|plan| named(plan, s)).cloned().unwrap_or_else(|| panic!("no launch of {s}: {launched:?}"))
}

/// Whether `plan` launches `s`: its launch folder is named for it.
fn named(plan: &LaunchPlan, s: &SessionId) -> bool {
    plan.folder.file_name().is_some_and(|name| name == s.as_str())
}

/// The client the session's helper holds: on the socket and with the credential its launch hands it.
pub fn as_agent(plan: &LaunchPlan) -> Client {
    let socket = plan.mcp.args.iter().skip_while(|arg| *arg != "--socket").nth(1).unwrap_or_else(|| panic!("the helper names no socket: {plan:?}"));
    let credential = plan.mcp.env.get("TEND_SESSION_TOKEN").unwrap_or_else(|| panic!("the launch hands the helper no credential: {plan:?}"));
    Client::for_session(socket, credential).unwrap_or_else(|error| panic!("{error}"))
}

/// One MCP message, as the helper relays it, and the daemon's answer.
pub async fn mcp(agent: &Client, message: serde_json::Value) -> serde_json::Value {
    match agent.mcp(&message.to_string()).await {
        Ok(McpPosted::Answer(answer)) => serde_json::from_str(&answer).unwrap_or_else(|error| panic!("{answer}: {error}")),
        posted => panic!("{message} was not answered: {posted:?}"),
    }
}

/// The files on its daemon's machine a launch of `s` reads, which Tend writes before it launches:
/// everything in its launch folder, as D11's record names it for the launch.
pub async fn launch_inputs(d: &Daemons<'_>, s: &SessionId) -> Vec<PathBuf> {
    let launched = d.daemons.iter().find_map(|daemon| daemon.on.program.launches().into_iter().find(|plan| named(plan, s)).map(|plan| (daemon, plan)));
    let (daemon, plan) = launched.unwrap_or_else(|| panic!("no daemon launched {s}"));
    let folder = plan.folder;
    daemon.on.world.files.list(&folder).await.unwrap_or_else(|error| panic!("{s}'s launch folder {}: {error}", folder.display()))
}

/// The hook kinds cancellation must reach, each as a scarf or a call runs it.
pub const HOOK_KINDS: &[&str] = &["rule pass", "health run", "action", "judge", "core call", "forwarded call", "isolate run", "monitor check"];

/// The cancel table's code-only scarf, whose Tendy's rules hold, and which judges every call; the
/// harness compiles it in.
pub const HOLD: &str = "hold";
/// The cancel table's agent scarf, whose tools hold.
pub const HOLDER: &str = "holder";

/// A code Tendy standing in for a pull request's station: each tick it would start a session whose
/// brief is `REVIEW`, once, and writes what its start answered at `REVIEWED`.
pub const REVIEWS: &str = "reviews";
pub const REVIEWED: &str = "/reviews/answered";
/// The brief `REVIEWS` starts its session on.
pub const REVIEW: &str = "Review o/r#7.";

/// The person starts the code Tendy wearing `scarf` on Home's machine.
pub async fn start_tendy(d: &Daemons<'_>, scarf: &'static str) {
    let start = TendyStart { scarf: ScarfId::from_static(scarf), garden: tend_wire::next::GardenId::from_static("home"), machine: d.machine(0).to_string() };
    let answer = d.client(0).call::<TendiesStart>(&start).await.unwrap_or_else(|error| refused("tendies.start", error));
    assert!(matches!(answer, Answer::Done(_)), "the person starts the {scarf} Tendy: {answer:?}");
}

/// A hook the cancel table holds: the runs it is, each on its daemon by its id, the first the one
/// the person cancels, and the folder its writes go to on whichever daemon runs it.
pub struct Hook {
    runs: Vec<(usize, String)>,
    writes: &'static str,
}

/// No time passes between looks for a run.
const NOW: std::time::Duration = std::time::Duration::ZERO;
/// Time passing between looks for a run a Tendy's tick starts.
const TICK: std::time::Duration = std::time::Duration::from_secs(10);

/// Every run daemon `at` holds now: its id, and what it is.
async fn runs(d: &Daemons<'_>, at: usize) -> Vec<RunLine> {
    d.client(at).call::<RunsList>(&types::NoInput {}).await.unwrap_or_else(|error| refused("runs.list", error))
}

/// The run on daemon `at` whose words begin `what`, once it runs: `wait` passes on the clock
/// between looks.
async fn run_of(d: &Daemons<'_>, at: usize, what: &str, wait: std::time::Duration) -> String {
    for _ in 0..1000 {
        if let Some(line) = runs(d, at).await.into_iter().find(|line| line.what.starts_with(what)) {
            return line.run;
        }
        d.clock().advance(wait);
        tokio::task::yield_now().await;
    }
    panic!("daemon {at} runs nothing that is {what}: {:?}", runs(d, at).await.iter().map(|line| &line.what).collect::<Vec<_>>())
}

/// Calls `P` with `input` on a task of its own, since it answers only once its hook ends.
fn meanwhile<P: Procedure + 'static>(client: Client, input: P::Input)
where
    P::Input: Send + Sync + 'static,
    P::Output: Send,
{
    tokio::spawn(async move { drop(client.call::<P>(&input).await) });
}

/// `s`'s agent calls `tool`, on a task of its own.
fn calls_meanwhile(d: &Daemons<'_>, s: &SessionId, tool: &str) {
    let (agent, called) = (as_agent(&launch_of(d, s)), tools_call(tool, json!({})));
    tokio::spawn(async move { drop(agent.mcp(&called.to_string()).await) });
}

/// Starts the cancel table's Tendy on daemon `on`'s machine, from Home, on a task of its own.
fn tendy_meanwhile(d: &Daemons<'_>, on: usize) {
    let start = TendyStart { scarf: ScarfId::from_static(HOLD), garden: tend_wire::next::GardenId::from_static("home"), machine: d.machine(on).to_string() };
    meanwhile::<TendiesStart>(d.client(0), start);
}

/// Starts a hook of `kind` on Home that holds until cancelled, and answers it once it runs.
pub async fn hold(d: &Daemons<'_>, kind: &str) -> Hook {
    let hook = |runs: Vec<(usize, String)>, writes| Hook { runs, writes };
    match kind {
        "rule pass" => {
            tendy_meanwhile(d, 0);
            hook(vec![(0, run_of(d, 0, "rule pass of hold", NOW).await)], "pass")
        }
        "health run" => hook(vec![(0, run_of(d, 0, "rule health of hold", TICK).await)], "health"),
        "action" => {
            let tendies = d.client(0).call::<TendiesList>(&types::NoInput {}).await.unwrap_or_else(|error| refused("tendies.list", error));
            let tendy = tendies.into_iter().find(|tendy| tendy.scarf.as_str() == HOLD).unwrap_or_else(|| panic!("no {HOLD} Tendy runs"));
            meanwhile::<TendiesPress>(d.client(0), TendyPress { tendy: tendy.id, action: ActionId::from_static("hold"), input: serde_json::Value::Null });
            hook(vec![(0, run_of(d, 0, "rule action of hold", NOW).await)], "action")
        }
        "judge" => {
            let s = spawn_on(&d.client(0), HOLDER, "judged").await;
            calls_meanwhile(d, &s, "hold_judged");
            hook(vec![(0, run_of(d, 0, "rule judge of hold", NOW).await)], "judge")
        }
        "core call" => {
            let s = spawn_on(&d.client(0), HOLDER, "caller").await;
            calls_meanwhile(d, &s, "hold_call");
            hook(vec![(0, run_of(d, 0, "call of hold.call", NOW).await)], "call")
        }
        "forwarded call" => {
            tendy_meanwhile(d, 1);
            let near = run_of(d, 0, "tendies.start of hold forwarded", NOW).await;
            hook(vec![(0, near), (1, run_of(d, 1, "rule pass of hold", NOW).await)], "pass")
        }
        "isolate run" => {
            let s = spawn_on(&d.client(0), HOLDER, "scripted").await;
            let script = WorkflowRun { source: "const meta = {\"phases\": []};\nawait call(\"hold.isolate\", {});".to_owned(), args: json!({}) };
            meanwhile::<WorkflowsRun>(as_agent(&launch_of(d, &s)), script);
            let pass = run_of(d, 0, "workflow ", NOW).await;
            hook(vec![(0, pass), (0, run_of(d, 0, "call of hold.isolate", NOW).await)], "isolate")
        }
        "monitor check" => {
            let s = spawn_on(&d.client(0), HOLDER, "watcher").await;
            calls_meanwhile(d, &s, "hold_monitor");
            hook(vec![(0, run_of(d, 0, "call of hold.check", NOW).await)], "check")
        }
        other => panic!("the cancel table holds no {other}"),
    }
}

/// The person cancels the hook's first run.
pub async fn cancel(d: &Daemons<'_>, hook: &Hook) {
    let (at, run) = &hook.runs[0];
    d.client(*at).call::<RunsCancel>(&RunOf { run: run.clone() }).await.unwrap_or_else(|error| refused("runs.cancel", error));
}

/// Whether every run of the hook has ended, and how many writes its hook made on every daemon.
pub async fn settled(d: &Daemons<'_>, hook: &Hook) -> (bool, usize) {
    let mut ended = false;
    for _ in 0..100 {
        let mut live = Vec::new();
        for at in 0..d.daemons.len() {
            live.extend(runs(d, at).await.into_iter().map(|line| (at, line.run)));
        }
        ended = hook.runs.iter().all(|run| !live.contains(run));
        if ended {
            break;
        }
        tokio::task::yield_now().await;
    }
    let mut writes = 0;
    for daemon in &d.daemons {
        writes += daemon.on.world.files.list(&Path::new("/holds").join(hook.writes)).await.map_or(0, |written| written.len());
    }
    (ended, writes)
}

/// Daemon `at` hands over to a newcomer of the same build, composed through the scenario's harness on
/// the same machine and install, so the two contest one writer and one socket. The old daemon runs
/// until the newcomer's compose is done, and stops after.
pub async fn hand_over(d: &mut Daemons<'_>, at: usize) {
    let newcomer = d.daemon(at).on.compose(d.harness, &d.pipe, &d.repo).await;
    d.daemons[at].running = Mutex::new(newcomer);
}

/// How many warnings and errors daemon `at`'s log groups hold, each group by its count: an error or
/// a throw is an error, anything else a warning.
pub async fn logged(d: &Daemons<'_>, at: usize) -> (usize, usize) {
    let count = |group: &types::LogGroup| usize::try_from(group.count.as_u64().unwrap_or_default()).unwrap_or(usize::MAX);
    let (mut warnings, mut errors) = (0, 0);
    for group in log_groups(&d.client(at)).await {
        match group.kind {
            types::LogGroupKind::Error | types::LogGroupKind::Threw => errors += count(&group),
            types::LogGroupKind::Git | types::LogGroupKind::Stall => warnings += count(&group),
        }
    }
    (warnings, errors)
}
