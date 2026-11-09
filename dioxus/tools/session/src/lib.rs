//! A session's own reach, each through `Cx` as the calling session: monitors that wake it, a file
//! given to the person or shown on its desk, a workflow it starts, and reads of the sessions beside
//! it, whom its garden decides.

use std::path::PathBuf;
use std::sync::Arc;

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tend_sdk::{
    Answer, BoxFuture, Brief, Cx, Done, Hand, MonitorId, MonitorSpec, Refusal, RefusalKind, RosterEntry, ScarfId, Schema, SessionCall, SessionId, SessionRef,
    Then, Tool, ToolId, Toolset, ToolsetId, TranscriptPage, When,
};

/// What a session names itself by where a tool takes a session.
const ME: &str = "me";
/// How a tool names the session it takes.
const SESSION: &str = "\"me\", or a session's id or callsign.";

pub fn toolset() -> Toolset {
    let tools: Vec<Arc<dyn Tool>> = vec![
        Arc::new(MonitorsAdd),
        Arc::new(MonitorsList),
        Arc::new(MonitorsRemove),
        Arc::new(FilesGive),
        Arc::new(FilesReveal),
        Arc::new(WorkflowsRun),
        Arc::new(HelpersStart),
        Arc::new(PeersList),
        Arc::new(PeersTranscript),
        Arc::new(BoardRead),
        Arc::new(BoardImage),
        Arc::new(ReportsFile),
        Arc::new(SessionCompact),
    ];
    Toolset { id: ToolsetId::from_static("session"), tools, settings: Vec::new(), secrets: Vec::new() }
}

fn refused(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

fn decode<T: DeserializeOwned>(input: Value) -> Result<T, Refusal> {
    serde_json::from_value(input).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))
}

/// The session the caller acts as; a tool here is only a session's.
fn own(cx: &Cx) -> Result<&SessionId, Refusal> {
    match &cx.caller().who {
        Hand::Session(session) => Ok(session),
        other => Err(refused(RefusalKind::Denied, format!("only a session calls this, not {other:?}"))),
    }
}

fn named(cx: &Cx, session: &str) -> Result<SessionRef, Refusal> {
    match session {
        ME => own(cx).map(SessionRef::from),
        other => Ok(SessionRef::new(other)),
    }
}

/// Asks `call` of the session `session` names, as the caller.
async fn ask_of(cx: &Cx, session: &str, call: impl FnOnce(SessionRef) -> SessionCall) -> Answer {
    match named(cx, session) {
        Ok(session) => cx.session(call(session)).await,
        Err(refusal) => Answer::Refused(refusal),
    }
}

/// One tool, written as its id, whether it only reads, its schema and its call.
macro_rules! tool {
    ($name:ident, $id:literal, $only_reads:literal, $schema:expr, $input:ty, |$cx:ident, $decoded:ident| $call:expr) => {
        struct $name;

        impl Tool for $name {
            fn id(&self) -> ToolId {
                ToolId::from_static($id)
            }

            fn only_reads(&self) -> bool {
                $only_reads
            }

            fn input(&self) -> Schema {
                Schema($schema)
            }

            fn call<'a>(&'a self, $cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
                Box::pin(async move {
                    match decode::<$input>(input) {
                        Ok($decoded) => $call,
                        Err(refusal) => Answer::Refused(refusal),
                    }
                })
            }
        }
    };
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MonitorInput {
    when: When,
    wake: String,
    body: String,
}

/// `input` as a monitor: the session its wake names, the caller when it says `me`.
fn monitor_of(cx: &Cx, MonitorInput { when, wake, body }: MonitorInput) -> Result<MonitorSpec, Refusal> {
    let to = named(cx, &wake)?;
    let to = SessionId::parse(to.as_str()).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))?;
    Ok(MonitorSpec { when, then: Then::Wake { to, body } })
}

fn when_schema() -> Value {
    let ms = json!({ "type": "integer", "description": "Milliseconds." });
    let at = json!({ "type": "object", "properties": { "at": { "type": "string", "format": "date-time", "description": "An RFC 3339 moment." } }, "required": ["at"], "additionalProperties": false, "description": "Once, at this moment." });
    let every =
        json!({ "type": "object", "properties": { "every": ms }, "required": ["every"], "additionalProperties": false, "description": "On a schedule." });
    let check = json!({
        "type": "object",
        "properties": {
            "check": {
                "type": "object",
                "properties": { "every": ms, "tool": { "type": "string" }, "input": {} },
                "required": ["every", "tool", "input"],
                "additionalProperties": false,
            },
        },
        "required": ["check"],
        "additionalProperties": false,
        "description": "Calls one of your tools on a schedule and wakes when its answer differs from the one before. The first check runs now, wakes no one, and refuses the monitor if the call is refused.",
    });
    json!({ "oneOf": [at, every, check] })
}

tool!(
    MonitorsAdd,
    "monitors.add",
    false,
    json!({
        "type": "object",
        "properties": {
            "when": when_schema(),
            "wake": { "type": "string", "description": SESSION },
            "body": { "type": "string", "description": "The mail the wake sends." },
        },
        "required": ["when", "wake", "body"],
        "additionalProperties": false,
        "description": "Wakes a session at a moment, on a schedule, or when a tool's answer changes. You hold at most five, and they end when you end. While the person has automations off, a wake waits.",
    }),
    MonitorInput,
    |cx, input| match monitor_of(cx, input) {
        Ok(monitor) => cx.monitor(monitor).await,
        Err(refusal) => Answer::Refused(refusal),
    }
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoInput {}

fn monitors_of(listed: Vec<(MonitorId, MonitorSpec)>) -> Value {
    Value::Array(listed.into_iter().map(|(id, spec)| json!({ "monitor": id, "spec": spec })).collect())
}

tool!(
    MonitorsList,
    "monitors.list",
    true,
    json!({ "type": "object", "properties": {}, "additionalProperties": false, "description": "The monitors you added that still run." }),
    NoInput,
    |cx, _input| Answer::Done(Done::new("monitors", monitors_of(cx.monitors())))
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RemoveInput {
    monitor: MonitorId,
}

tool!(
    MonitorsRemove,
    "monitors.remove",
    false,
    json!({
        "type": "object",
        "properties": { "monitor": { "type": "string" } },
        "required": ["monitor"],
        "additionalProperties": false,
        "description": "Removes one of your monitors; it never fires again.",
    }),
    RemoveInput,
    |cx, input| cx.unmonitor(&input.monitor).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct GiveInput {
    path: PathBuf,
}

tool!(
    FilesGive,
    "files.give",
    false,
    json!({
        "type": "object",
        "properties": { "path": { "type": "string", "description": "The file's absolute path on your machine." } },
        "required": ["path"],
        "additionalProperties": false,
        "description": "Gives the person a copy of a file you made: a sheet, a csv, a screenshot, a video. A folder is refused: zip it first.",
    }),
    GiveInput,
    |cx, input| cx.session(SessionCall::Give { path: input.path }).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RevealInput {
    file: String,
}

tool!(
    FilesReveal,
    "files.reveal",
    false,
    json!({
        "type": "object",
        "properties": { "file": { "type": "string", "description": "The path, relative to your working folder." } },
        "required": ["file"],
        "additionalProperties": false,
        "description": "Shows the person a file on your Desk instead of describing where it is.",
    }),
    RevealInput,
    |cx, input| cx.session(SessionCall::Reveal { file: input.file }).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WorkflowInput {
    source: String,
    args: Value,
}

tool!(
    WorkflowsRun,
    "workflows.run",
    false,
    json!({
        "type": "object",
        "properties": {
            "source": { "type": "string", "description": "The script. Its first statement is a pure-literal `const meta = { name, phases }`; then `agent({ scarf, brief })`, `parallel`, `pipeline` and `phase`." },
            "args": { "description": "What the script reads as `args`." },
        },
        "required": ["source", "args"],
        "additionalProperties": false,
        "description": "Starts a workflow as yours and answers its run at once; each `agent` step starts a Tendy in your garden. Its end reaches you by mail.",
    }),
    WorkflowInput,
    |cx, input| cx.session(SessionCall::RunWorkflow { source: input.source, args: input.args }).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct HelperInput {
    scarf: ScarfId,
    brief: String,
}

tool!(
    HelpersStart,
    "helpers.start",
    false,
    json!({
        "type": "object",
        "properties": {
            "scarf": { "type": "string", "description": "One of the scarves your scarf lets your helpers wear; a refusal names them." },
            "brief": { "type": "string", "description": "The helper's first words: the work, whole, as it will read it." },
        },
        "required": ["scarf", "brief"],
        "additionalProperties": false,
        "description": "Starts a helper: a Tendy of your own, standing in your garden, which answers to you and ends when you end. Answers its session; read its work with peers.transcript and board.read.",
    }),
    HelperInput,
    |cx, input| cx.start(&input.scarf, Brief::new(input.brief)).await
);

fn line_of(entry: &RosterEntry) -> Value {
    json!({ "id": entry.id, "callsign": entry.callsign, "scarf": entry.scarf, "state": entry.state })
}

/// The caller as the roster has it and every session beside it.
fn peers_of(cx: &Cx) -> Result<Done, Refusal> {
    let session = own(cx)?;
    let roster = cx.roster();
    let you = roster.get(session).ok_or_else(|| refused(RefusalKind::Gone, format!("{session} is not on the roster")))?;
    let peers: Vec<Value> = roster.peers(session).into_iter().map(line_of).collect();
    Ok(Done::new("you", line_of(you)).with("garden", you.garden.as_str()).with("peers", peers))
}

tool!(
    PeersList,
    "peers.list",
    true,
    json!({
        "type": "object",
        "properties": {},
        "additionalProperties": false,
        "description": "You and the live sessions in your garden, each with its id, callsign, scarf and state. Mail one with messages.mail; read what it did with peers.transcript and board.read.",
    }),
    NoInput,
    |cx, _input| peers_of(cx).map_or_else(Answer::Refused, Answer::Done)
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TranscriptInput {
    session: String,
    page: TranscriptPage,
}

fn cursor_schema(side: &str) -> Value {
    json!({ "type": "object", "properties": { side: { "type": "string", "description": "A row's cursor, unchanged." } }, "required": [side], "additionalProperties": false })
}

tool!(
    PeersTranscript,
    "peers.transcript",
    true,
    json!({
        "type": "object",
        "properties": {
            "session": { "type": "string", "description": SESSION },
            "page": { "oneOf": [{ "enum": ["recent"] }, cursor_schema("older"), cursor_schema("newer")], "description": "\"recent\" for the newest rows, or the page on one side of a row's cursor." },
        },
        "required": ["session", "page"],
        "additionalProperties": false,
        "description": "One page of a conversation, yours or that of a session in your garden; no read returns a whole conversation.",
    }),
    TranscriptInput,
    |cx, input| ask_of(cx, &input.session, |session| SessionCall::Transcript { session, page: input.page }).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BoardInput {
    session: String,
}

tool!(
    BoardRead,
    "board.read",
    true,
    json!({
        "type": "object",
        "properties": { "session": { "type": "string", "description": SESSION } },
        "required": ["session"],
        "additionalProperties": false,
        "description": "A board in words, yours or that of a session in your garden: what each region shows and each page's text.",
    }),
    BoardInput,
    |cx, input| ask_of(cx, &input.session, |session| SessionCall::Board { session }).await
);

tool!(
    BoardImage,
    "board.image",
    true,
    json!({
        "type": "object",
        "properties": { "session": { "type": "string", "description": SESSION } },
        "required": ["session"],
        "additionalProperties": false,
        "description": "A board as a picture, yours or that of a session in your garden, as the Tend app showing it draws it: answers the path of a PNG to read. Refused while no app shows that board.",
    }),
    BoardInput,
    |cx, input| ask_of(cx, &input.session, |session| SessionCall::BoardImage { session }).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReportInput {
    title: String,
    tried: String,
    happened: String,
    expected: String,
    evidence: Vec<String>,
}

tool!(
    ReportsFile,
    "reports.file",
    false,
    json!({
        "type": "object",
        "properties": {
            "title": { "type": "string", "description": "The problem in one line." },
            "tried": { "type": "string", "description": "What you tried." },
            "happened": { "type": "string", "description": "What happened." },
            "expected": { "type": "string", "description": "What you expected." },
            "evidence": { "type": "array", "items": { "type": "string" }, "description": "Log lines or output you saw, [] when none." },
        },
        "required": ["title", "tried", "happened", "expected", "evidence"],
        "additionalProperties": false,
        "description": "Report a problem with Tend itself: a refusal that looks wrong, a press or verb that did nothing, an error Tend raised. A report naming the same failure as an earlier one joins it.",
    }),
    ReportInput,
    |cx, input| {
        let ReportInput { title, tried, happened, expected, evidence } = input;
        match own(cx) {
            Ok(_) => cx.session(SessionCall::Report { title, tried, happened, expected, evidence }).await,
            Err(refusal) => Answer::Refused(refusal),
        }
    }
);

/// The most a compaction's note holds, in characters.
const KEEP_MOST: usize = 4096;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CompactInput {
    keep: String,
}

/// The note as a compaction keeps it: some words, and no more than `KEEP_MOST` characters.
fn note(keep: String) -> Result<String, Refusal> {
    match keep.trim().is_empty() {
        true => Err(refused(RefusalKind::Invalid, "keep says what the compacted conversation must hold; it is empty")),
        false if keep.chars().count() > KEEP_MOST => Err(refused(RefusalKind::Invalid, format!("keep holds at most {KEEP_MOST} characters"))),
        false => Ok(keep),
    }
}

tool!(
    SessionCompact,
    "session.compact",
    false,
    json!({
        "type": "object",
        "properties": {
            "keep": { "type": "string", "description": "What the compacted conversation must hold: what you have done and its commits, the branch, and what comes next. At most 4096 characters." },
        },
        "required": ["keep"],
        "additionalProperties": false,
        "description": "Compacts your own conversation at a natural break, such as after a commit. It runs once this turn ends; Tend then tells you to carry on from your note. End your turn after calling it. A second call before it runs replaces the note.",
    }),
    CompactInput,
    |cx, input| match own(cx).and_then(|_| note(input.keep)) {
        Ok(keep) => cx.session(SessionCall::Compact { keep }).await,
        Err(refusal) => Answer::Refused(refusal),
    }
);

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::*;

    #[test]
    fn every_session_tool_declares_the_input_it_decodes() {
        let inputs = [
            ("monitors.add", input::<MonitorInput>()),
            ("monitors.list", input::<NoInput>()),
            ("monitors.remove", input::<RemoveInput>()),
            ("files.give", input::<GiveInput>()),
            ("files.reveal", input::<RevealInput>()),
            ("workflows.run", input::<WorkflowInput>()),
            ("helpers.start", input::<HelperInput>()),
            ("peers.list", input::<NoInput>()),
            ("peers.transcript", input::<TranscriptInput>()),
            ("board.read", input::<BoardInput>()),
            ("board.image", input::<BoardInput>()),
            ("reports.file", input::<ReportInput>()),
            ("session.compact", input::<CompactInput>()),
        ];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
