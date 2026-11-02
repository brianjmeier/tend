//! The verbs scenarios speak. The person's are today's procedures, called as the app calls them. A
//! handover composes a newcomer through the scenario's harness. An agent's own calls (tools, mail,
//! asks) go to the MCP endpoint as its session, with the credential its launch carries. The steps
//! nothing lets a scenario make yet fail, naming what they wait on, so arming a scenario shows what
//! it still needs.

use std::fmt::Display;
use std::path::PathBuf;
use std::sync::Mutex;

use serde_json::json;
use tend_client::{Client, McpPosted};
use tend_programs::LaunchPlan;
use tend_wire::r#gen::types::{ConversationPart, ConversationTranscriptRow, SessionsTranscriptAnswer};
use tend_wire::r#gen::{logs, sessions, stations, types};
use tend_wire::next::{Answer, Condition, HoldingsOf, SessionId, SessionsHoldings, Waits};
use tend_world::{Bytes, Exit, Files, Output, Script};

use crate::{Daemons, PROGRAM};

fn refused(procedure: &str, error: impl Display) -> ! {
    panic!("{procedure}: {error}")
}

fn owed(step: &str, until: &str) -> ! {
    panic!("the {step} step waits on {until} (contract lane)")
}

/// The station a scenario's sessions start on.
pub const BUILDER: &str = "builder";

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
    let conversation = types::SessionsSpawnInputConversation {
        prompt,
        program: Some(PROGRAM.to_owned()),
        cwd: None,
        env: None,
        skills: None,
        model: None,
        thinking_level: None,
        account: None,
        keep_alive: true,
    };
    let input = types::SessionsSpawnInput {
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
    };
    let answer = person.call::<sessions::Spawn>(&input).await.unwrap_or_else(|error| refused("sessions.spawn", error));
    answer.id.parse().unwrap_or_else(|error| refused("sessions.spawn", error))
}

/// The person's own words, queued behind a running turn.
pub async fn prompt(person: &Client, s: &SessionId, words: &str) {
    let input = types::SessionsPromptInput {
        id: s.to_string(),
        message: words.to_owned(),
        attachments: None,
        delivery: types::SessionsPromptInputDelivery::Queue,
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
pub async fn configure(person: &Client, station: &str, name: &str, value: &str) {
    let input = types::StationsConfigureInput { name: station.to_owned(), values: [(name.to_owned(), json!(value))].into() };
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

/// `s`'s agent calls `tool` with `arguments`, and hears the daemon's answer.
async fn call_with(d: &Daemons<'_>, s: &SessionId, tool: &str, arguments: serde_json::Value) -> Answer {
    let called = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": tool, "arguments": arguments } });
    let answer = mcp(&as_agent(&launch_of(d, s)), called).await;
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

/// Starts a hook of `kind` that holds until cancelled; answers how to name it to `cancel`.
pub async fn hold(_d: &Daemons<'_>, _kind: &str) -> String {
    owed("hold", "a test scarf whose hooks hold until cancelled (D4's registry)")
}

pub async fn cancel(_d: &Daemons<'_>, _hook: &str) {
    owed("cancel", "a test scarf whose hooks hold until cancelled (D4's registry)")
}

/// Whether the hook has ended, and how many writes it made since it started.
pub async fn settled(_d: &Daemons<'_>, _hook: &str) -> (bool, usize) {
    owed("settled", "a test scarf whose hooks hold until cancelled (D4's registry)")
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
