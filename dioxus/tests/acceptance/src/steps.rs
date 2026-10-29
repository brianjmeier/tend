//! The verbs scenarios speak. The person's are today's procedures, called as the app calls them. A
//! handover composes a newcomer through the scenario's harness. An agent's own calls (mail, asks)
//! and the runtime's hooks reach the daemon only through a session's program or a scarf, and nothing
//! lets a scenario make one yet: those steps fail, naming what they wait on, so arming a scenario
//! shows what it still needs.

use std::fmt::Display;
use std::sync::Mutex;

use tend_client::Client;
use tend_wire::r#gen::{sessions, types};
use tend_wire::next::SessionId;
use tend_wire::transcript::{Part, Transcript};

use crate::{Daemons, PROGRAM};

fn refused(procedure: &str, error: impl Display) -> ! {
    panic!("{procedure}: {error}")
}

fn owed(step: &str, until: &str) -> ! {
    panic!("the {step} step waits on {until} (contract lane)")
}

/// A session on a conversation that stays alive, with no first prompt.
pub async fn spawn(person: &Client, name: &str) -> SessionId {
    let conversation = types::SessionsSpawnInputConversation {
        prompt: None,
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
        station_id: "builder".to_owned(),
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

pub async fn transcript(person: &Client, s: &SessionId) -> Transcript {
    let input = types::SessionsTranscriptInput { id: s.to_string(), read: None, cursor: None, content_id: None, offset: None };
    person.transcript(&input).await.unwrap_or_else(|error| refused("sessions.transcript", error))
}

/// How many of the transcript's rows say `words`.
pub fn mentions(transcript: &Transcript, words: &str) -> usize {
    let says = |part: &Part| match part {
        Part::Text { text } | Part::Note { text, .. } => text.contains(words),
        _ => false,
    };
    transcript.items.iter().filter(|row| row.item.parts.iter().any(says)).count()
}

/// How many board fills and given files the daemon still holds for `s`.
pub async fn holdings(_person: &Client, _s: &SessionId) -> usize {
    owed("holdings", "a wire read of a session's board fills and given files (D21, D29)")
}

/// `from`'s agent mails `to`.
pub async fn mail(_d: &Daemons<'_>, _from: &SessionId, _to: &SessionId, _words: &str) {
    owed("mail", "a scripted agent call that reaches the daemon (C6's fake program through the plan's MCP server)")
}

/// `from`'s agent asks the person `question`; answers the ask's id.
pub async fn raise_ask(_d: &Daemons<'_>, _from: &SessionId, _question: &str) -> String {
    owed("raise_ask", "a scripted agent call that reaches the daemon (C6's fake program through the plan's MCP server)")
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
