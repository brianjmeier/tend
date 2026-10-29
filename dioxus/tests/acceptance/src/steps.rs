//! The verbs scenarios speak. The person's are today's procedures, called as the app calls them. A
//! handover composes a newcomer through the scenario's harness. An agent's own calls (mail, asks)
//! and the runtime's hooks reach the daemon only through a session's program or a scarf, and nothing
//! lets a scenario make one yet: those steps fail, naming what they wait on, so arming a scenario
//! shows what it still needs.

use std::fmt::Display;
use std::path::PathBuf;
use std::sync::Mutex;

use tend_client::Client;
use tend_wire::r#gen::types::{ConversationPart, ConversationTranscriptRow, SessionsTranscriptAnswer};
use tend_wire::r#gen::{logs, sessions, types};
use tend_wire::next::{Answer, SessionId};
use tend_world::{Bytes, Exit, Output, Script};

use crate::{Daemons, PROGRAM};

fn refused(procedure: &str, error: impl Display) -> ! {
    panic!("{procedure}: {error}")
}

fn owed(step: &str, until: &str) -> ! {
    panic!("the {step} step waits on {until} (contract lane)")
}

const AGENT_CALL: &str = "R2 serving D2's MCP endpoint, which the step calls as its session (C1's Client::for_session, with the credential its launch carries in C6's LaunchPlan.mcp.env)";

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
pub async fn holdings(_person: &Client, _s: &SessionId) -> usize {
    owed("holdings", "a wire read of a session's board fills and given files (D21, D29)")
}

/// `from`'s agent mails `to`, and hears the daemon's answer.
pub async fn mail(_d: &Daemons<'_>, _from: &SessionId, _to: &SessionId, _words: &str) -> Answer {
    owed("mail", AGENT_CALL)
}

/// `from`'s agent asks the person `question`; answers the ask's id.
pub async fn raise_ask(_d: &Daemons<'_>, _from: &SessionId, _question: &str) -> String {
    owed("raise_ask", AGENT_CALL)
}

/// The tools `s`'s program is served now, by name, as its MCP client lists them.
pub async fn tools(_d: &Daemons<'_>, _s: &SessionId) -> Vec<String> {
    owed("tools", AGENT_CALL)
}

/// `s`'s agent calls `tool`, and hears the daemon's answer.
pub async fn call(_d: &Daemons<'_>, _s: &SessionId, _tool: &str) -> Answer {
    owed("call", AGENT_CALL)
}

/// The files on its daemon's machine a launch of `s` reads, which Tend writes before it launches.
pub async fn launch_inputs(_d: &Daemons<'_>, _s: &SessionId) -> Vec<PathBuf> {
    owed("launch_inputs", "a session's launch inputs named where the daemon keeps them (D32, D11)")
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

/// How many warnings and errors daemon `at`'s log groups hold.
pub async fn logged(_d: &Daemons<'_>, _at: usize) -> (usize, usize) {
    owed("logged", "a wire read of the log groups (D7)")
}
