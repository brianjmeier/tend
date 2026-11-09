#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{
    Answer, Cx, GardenId, Hand, MachineId, MonitorSpec, RefusalKind, RosterEntry, ScarfId, SessionCall, SessionId, SessionRef, Then, ToolId, TranscriptPage,
    When, WorkState,
};

const ALL: [&str; 13] = [
    "monitors.add",
    "monitors.list",
    "monitors.remove",
    "files.give",
    "files.reveal",
    "workflows.run",
    "helpers.start",
    "peers.list",
    "peers.transcript",
    "board.read",
    "board.image",
    "reports.file",
    "session.compact",
];

fn entry(id: &'static str, callsign: &str, garden: &'static str) -> RosterEntry {
    RosterEntry {
        id: SessionId::from_static(id),
        callsign: callsign.to_owned(),
        scarf: ScarfId::from_static("builder"),
        garden: GardenId::from_static(garden),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    }
}

fn garden() -> Garden {
    let garden = Garden::new(vec![tool_session::toolset()], vec![fixture::scarf("builder", &ALL, Vec::new())]);
    garden.roster().put(entry("s-me", "tidal-wren", "billing"));
    garden.roster().put(entry("s-beside", "quiet-fern", "billing"));
    garden.roster().put(entry("s-far", "bright-owl", "reviews"));
    garden
}

fn me(garden: &Garden) -> Cx {
    garden.wear_as(&ScarfId::from_static("builder"), Hand::Session(SessionId::from_static("s-me"))).unwrap()
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    block_on(cx.call(&ToolId::parse(tool).unwrap(), input))
}

fn done(answer: Answer) -> tend_sdk::Done {
    match answer {
        Answer::Done(done) => done,
        other => panic!("it did not answer done: {other:?}"),
    }
}

// traces: T17 keep "`monitors.add` adds a monitor as the calling session"
#[test]
fn an_agent_adds_lists_and_removes_its_monitors_and_me_wakes_itself() {
    let garden = garden();
    let cx = me(&garden);

    let added = done(call(&cx, "monitors.add", json!({ "when": { "every": 60_000 }, "wake": "me", "body": "check the queue" })));
    let monitor = added.fields()["monitor"].as_str().unwrap().to_owned();
    let listed = done(call(&cx, "monitors.list", json!({})));
    let removed = call(&cx, "monitors.remove", json!({ "monitor": monitor }));
    let after = done(call(&cx, "monitors.list", json!({})));

    let every = std::time::Duration::from_mins(1);
    let want = MonitorSpec { when: When::Every(every), then: Then::Wake { to: SessionId::from_static("s-me"), body: "check the queue".to_owned() } };
    assert_eq!(garden.record().monitors[0].1, want);
    assert_eq!(listed.fields()["monitors"][0]["monitor"].as_str(), Some(monitor.as_str()));
    assert!(matches!(removed, Answer::Done(_)), "{removed:?}");
    assert_eq!(after.fields()["monitors"], json!([]));
}

// traces: T17 keep "`helpers.start { scarf, brief }` starts a helper as the calling session"
#[test]
fn a_helper_starts_as_the_calling_session_and_stands_in_its_own_garden() {
    let garden = garden();

    let started = done(call(&me(&garden), "helpers.start", json!({ "scarf": "builder", "brief": "Read the refund webhook." })));

    let helper = SessionId::parse(started.fields()["started"].as_str().unwrap()).unwrap();
    let start = &garden.record().starts[0];
    assert_eq!((&start.by, start.brief.text.as_str()), (&Hand::Session(SessionId::from_static("s-me")), "Read the refund webhook."));
    let roster = garden.roster().roster();
    let entry = roster.get(&helper).unwrap();
    assert_eq!(entry.garden, GardenId::of_session(&SessionId::from_static("s-me")));
    assert_eq!(entry.parent, Some(SessionId::from_static("s-me")));
}

#[test]
fn a_monitor_wakes_another_session_on_a_change_of_a_tools_answer() {
    let garden = garden();

    let check = json!({ "check": { "every": 300_000, "tool": "peers.list", "input": {} } });
    let added = call(&me(&garden), "monitors.add", json!({ "when": check, "wake": "s-beside", "body": "look" }));

    assert!(matches!(added, Answer::Done(_)), "{added:?}");
    let record = garden.record();
    let (_, spec) = &record.monitors[0];
    assert!(matches!(&spec.when, When::Check { tool, .. } if tool.as_str() == "peers.list"), "{spec:?}");
    let Then::Wake { to, .. } = &spec.then;
    assert_eq!(to.as_str(), "s-beside");
}

// traces: T17 keep "`peers.list` answers the caller and the live sessions in its garden"
#[test]
fn peers_are_those_in_the_callers_garden_and_it_is_told_which_one_it_is() {
    let garden = garden();

    let answer = done(call(&me(&garden), "peers.list", json!({})));

    assert_eq!(answer.fields()["you"]["callsign"], json!("tidal-wren"));
    assert_eq!(answer.fields()["garden"], json!("billing"));
    let peers: Vec<&str> = answer.fields()["peers"].as_array().unwrap().iter().map(|peer| peer["callsign"].as_str().unwrap()).collect();
    assert_eq!(peers, ["quiet-fern"], "another garden's session is no peer");
}

// traces: T17 keep "each read and each give goes through `Cx::session` as the calling session"
#[test]
fn each_call_goes_through_the_host_as_the_calling_session_and_me_names_it() {
    let garden = garden();
    let cx = me(&garden);

    call(&cx, "files.give", json!({ "path": "/made/sheet.csv" }));
    call(&cx, "files.reveal", json!({ "file": "src/app.rs" }));
    call(&cx, "workflows.run", json!({ "source": "const meta = {};", "args": { "n": 1 } }));
    call(&cx, "peers.transcript", json!({ "session": "quiet-fern", "page": "recent" }));
    call(&cx, "peers.transcript", json!({ "session": "me", "page": { "older": "12" } }));
    call(&cx, "board.read", json!({ "session": "s-beside" }));
    call(&cx, "board.image", json!({ "session": "s-beside" }));
    let report = json!({ "title": "Merge did nothing", "tried": "Merge on #12", "happened": "no answer", "expected": "a merge", "evidence": [] });
    call(&cx, "reports.file", report);
    call(&cx, "session.compact", json!({ "keep": "ticket one committed on brian/the-1; next the docs" }));

    let by = Hand::Session(SessionId::from_static("s-me"));
    let asked: Vec<SessionCall> = garden
        .record()
        .sessions
        .into_iter()
        .map(|(hand, call)| {
            assert_eq!(hand, by);
            call
        })
        .collect();
    assert_eq!(
        asked,
        vec![
            SessionCall::Give { path: "/made/sheet.csv".into() },
            SessionCall::Reveal { file: "src/app.rs".to_owned() },
            SessionCall::RunWorkflow { source: "const meta = {};".to_owned(), args: json!({ "n": 1 }) },
            SessionCall::Transcript { session: SessionRef::new("quiet-fern"), page: TranscriptPage::Recent },
            SessionCall::Transcript { session: SessionRef::new("s-me"), page: TranscriptPage::Older("12".to_owned()) },
            SessionCall::Board { session: SessionRef::new("s-beside") },
            SessionCall::BoardImage { session: SessionRef::new("s-beside") },
            SessionCall::Report {
                title: "Merge did nothing".to_owned(),
                tried: "Merge on #12".to_owned(),
                happened: "no answer".to_owned(),
                expected: "a merge".to_owned(),
                evidence: Vec::new(),
            },
            SessionCall::Compact { keep: "ticket one committed on brian/the-1; next the docs".to_owned() },
        ]
    );
}

// traces: T17 keep "an empty note or one past 4096 characters is refused and asks nothing"
#[test]
fn a_compaction_note_that_is_empty_or_past_its_length_is_refused_and_asks_nothing() {
    let garden = garden();
    let cx = me(&garden);

    for keep in [String::new(), "   ".to_owned(), "x".repeat(4097)] {
        let answer = call(&cx, "session.compact", json!({ "keep": keep }));
        assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "{answer:?}");
    }
    call(&cx, "session.compact", json!({ "keep": "é".repeat(4096) }));

    assert_eq!(garden.record().sessions.len(), 1, "only the note within its length is asked");
}

#[test]
fn only_a_session_calls_them() {
    let garden = garden();
    let tendy = garden.wear_as(&ScarfId::from_static("builder"), Hand::Tendy(tend_sdk::TendyId::parse("pantry").unwrap())).unwrap();

    for (tool, input) in [
        ("peers.list", json!({})),
        ("monitors.add", json!({ "when": { "every": 1000 }, "wake": "me", "body": "x" })),
        ("board.read", json!({ "session": "me" })),
        ("board.image", json!({ "session": "me" })),
        ("reports.file", json!({ "title": "t", "tried": "t", "happened": "h", "expected": "e", "evidence": [] })),
        ("session.compact", json!({ "keep": "the note" })),
    ] {
        let answer = call(&tendy, tool, input);
        assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "{tool}: {answer:?}");
    }
}

#[test]
fn a_call_the_input_does_not_decode_is_refused_saying_so() {
    let garden = garden();

    let answer = call(&me(&garden), "peers.transcript", json!({ "session": "me", "page": "sideways" }));

    assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "{answer:?}");
    assert!(garden.record().sessions.is_empty());
}
