//! The scenarios, each written from its known-issues group's invariant (`known-issues.md`, the
//! oracle) and named for what it proves.

use std::path::Path;
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use serde_json::json;
use tend_client::McpPosted;
use tend_programs::record::Traffic;
use tend_programs::{Delivery, LaunchPlan, Mode, Program, ProgramEvent, Resume, Step};
use tend_repo::{Remote, Repo};
use tend_wire::r#gen::sessions;
use tend_wire::r#gen::types::{ConversationGlanceStatus, SessionsAwaitInputSessionUntil as Until, SessionsShowInput, SessionsTranscriptAnswer};
use tend_wire::next::{Address, Answer, Refusal, RefusalKind, RoleName, SessionId};
use tend_world::{Files, RefName};

use crate::{Daemons, KiGroup, ModuleId, Scenario, steps};

const MAIL: &str = "the refund webhook is ready for you";
const GRACE: Duration = Duration::from_secs(10);

pub const STOP_DURING_MAIL_DELIVERY: Scenario = Scenario {
    name: "stop_during_mail_delivery",
    groups: &[KiGroup("1"), KiGroup("2")],
    needs: &[ModuleId("D5"), ModuleId("D26")],
    run: stop_during_mail_delivery,
};

fn stop_during_mail_delivery<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let sender = steps::spawn(&person, "sender").await;
        let receiver = steps::spawn(&person, "receiver").await;
        d.program(0).play(vec![Step::Say("reading the mail".to_owned()), Step::Run("make test".to_owned())]);
        steps::mail(d, &sender, &Address::Session(receiver.clone()), MAIL).await;
        steps::until(&person, &receiver, Until::Running).await;
        steps::stop(&person, &receiver).await;
        d.clock().advance(Duration::from_mins(15));
        let (received, heard) = (steps::transcript(&person, &receiver).await, steps::transcript(&person, &sender).await);
        assert_eq!(steps::mentions(&received, MAIL), 1, "the mail started one turn, and the stop holds it");
        assert_eq!(steps::mentions(&heard, receiver.as_str()), 1, "the sender hears once");
    }
    .boxed()
}

pub const ASK_ANSWERED_FROM_HOME_ACROSS_TWO_DAEMONS: Scenario = Scenario {
    name: "ask_answered_from_home_across_two_daemons",
    groups: &[KiGroup("6"), KiGroup("26")],
    needs: &[ModuleId("D27"), ModuleId("D10")],
    run: ask_answered_from_home_across_two_daemons,
};

fn ask_answered_from_home_across_two_daemons<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let (home, devbox) = (d.client(0), d.client(1));
        let asker = steps::spawn(&devbox, "asker").await;
        let ask = steps::raise_ask(d, &asker, "Should refunds go out nightly?").await;
        let collected = steps::open_asks(&home).await;
        assert!(collected.iter().any(|(session, open)| *session == asker.as_str() && open.id == ask), "Home collects the devbox's ask");
        d.pipe().cut(d.machine(1));
        steps::answer(&home, &asker, &ask, "Nightly").await;
        d.clock().advance(Duration::from_secs(60));
        let heard = steps::transcript(&devbox, &asker).await;
        assert_eq!(steps::mentions(&heard, "Nightly"), 1, "the answer lands once across the redial");
        assert!(steps::open_asks(&home).await.iter().all(|(_, open)| open.id != ask), "the answered ask leaves Home's asks");
    }
    .boxed()
}

pub const END_FREES_EVERYTHING: Scenario = Scenario {
    name: "end_frees_everything",
    groups: &[KiGroup("24")],
    needs: &[ModuleId("D11"), ModuleId("D15"), ModuleId("D21"), ModuleId("D29")],
    run: end_frees_everything,
};

fn end_frees_everything<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let remote = Remote::parse("git@example.com:tend/refunds.git").unwrap_or_else(|error| panic!("{error}"));
        d.repo().serve(&remote);
        let s = steps::spawn(&person, "builder").await;
        let clone = d.repo().ensure(&remote).await.unwrap_or_else(|error| panic!("{error:?}"));
        let worktrees = d.repo().worktrees(&clone).await.unwrap_or_else(|error| panic!("{error:?}"));
        let (worktree, _) = worktrees.first().unwrap_or_else(|| panic!("{s} holds no worktree"));
        let unsent = d.repo().commit(worktree).unwrap_or_else(|error| panic!("{error:?}"));
        steps::end(&person, &s).await;
        let archive = RefName::parse(&format!("refs/tend/archive/{s}")).unwrap_or_else(|error| panic!("{error}"));
        assert_eq!(d.repo().tip(&remote, &archive), Some(unsent), "unpushed work is archived before the worktree goes");
        assert_eq!(d.repo().worktrees(&clone).await.map(|left| left.len()), Ok(0), "the worktree is removed");
        assert!(d.world(0).processes.live().is_empty(), "the process group is killed");
        assert_eq!(steps::holdings(&person, &s).await, 0, "its board fills and given files are dropped");
        assert!(person.call::<sessions::Show>(&SessionsShowInput { id: s.to_string() }).await.is_err(), "its record is gone");
    }
    .boxed()
}

pub const CANCEL_TABLE: Scenario = Scenario {
    name: "cancel_table",
    groups: &[KiGroup("7"), KiGroup("D")],
    needs: &[ModuleId("D3"), ModuleId("D10"), ModuleId("D23"), ModuleId("D28"), ModuleId("D30")],
    run: cancel_table,
};

fn cancel_table<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        for kind in steps::HOOK_KINDS {
            let hook = steps::hold(d, kind).await;
            steps::cancel(d, &hook).await;
            d.clock().advance(GRACE);
            let (ended, writes) = steps::settled(d, &hook).await;
            d.clock().advance(GRACE);
            assert!(ended, "a cancelled {kind} ends within the grace");
            assert_eq!(steps::settled(d, &hook).await, (true, writes), "a cancelled {kind} writes nothing after");
        }
    }
    .boxed()
}

pub const HANDOVER_MID_TURN: Scenario = Scenario {
    name: "handover_mid_turn",
    groups: &[KiGroup("8")],
    needs: &[ModuleId("D32"), ModuleId("D34"), ModuleId("D5"), ModuleId("D8")],
    run: handover_mid_turn,
};

fn handover_mid_turn<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let s = steps::spawn(&person, "builder").await;
        steps::until(&person, &s, Until::Alive).await;
        steps::commands_hold(d, 0);
        d.program(0).play(vec![Step::Say("building".to_owned()), Step::Run("make build".to_owned())]);
        d.program(0).play(vec![Step::Run("make build".to_owned())]);
        steps::prompt(&person, &s, "build the refund step").await;
        steps::until(&person, &s, Until::Running).await;
        let program = d.program(0);
        let launched = program.launches().len();
        let said: Vec<ProgramEvent> = program
            .traffic()
            .iter()
            .flat_map(|traffic| match traffic {
                Traffic::Received(message) => program.translate(message),
                Traffic::Sent(_) => Vec::new(),
            })
            .collect();
        steps::hand_over(d, 0).await;
        steps::until(&person, &s, Until::Running).await;
        let relaunched = d.program(0).launches().split_off(launched);
        let resumed = matches!(relaunched.as_slice(), [LaunchPlan { resume: Some(Resume::Continue(token)), .. }] if said.contains(&ProgramEvent::Resumable(token.clone())));
        assert!(resumed, "the new daemon relaunches the session once, on the conversation its program named: {relaunched:?}");
        assert_eq!(steps::logged(d, 0).await, (1, 0), "the cut-off work logs one warning and no error");
    }
    .boxed()
}

pub const C2_ROUND_TRIP: Scenario = Scenario {
    name: "c2_round_trip",
    groups: &[],
    needs: &[
        ModuleId("D2"),
        ModuleId("D6"),
        ModuleId("D10"),
        ModuleId("D11"),
        ModuleId("D14"),
        ModuleId("D20"),
        ModuleId("D21"),
        ModuleId("D24"),
        ModuleId("D27"),
    ],
    run: c2_round_trip,
};

/// What the daemon serves of a C2 fixture's shape: the fixture's file name and a call that decodes
/// the served answer as that shape. A procedure joins once the daemon serves it.
type Served = (&'static str, for<'a> fn(&'a tend_client::Client) -> BoxFuture<'a, Result<(), String>>);

pub const SERVED: &[Served] = &[];

fn c2_round_trip<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../crates/tend-wire/fixtures/next");
        let listed = std::fs::read_dir(&fixtures).unwrap_or_else(|error| panic!("{}: {error}", fixtures.display()));
        let names: Vec<String> = listed.flatten().map(|entry| entry.file_name().to_string_lossy().into_owned()).collect();
        for name in &names {
            assert!(SERVED.iter().any(|(fixture, _)| fixture == name), "no procedure serves {name}");
        }
        for (fixture, decodes) in SERVED {
            assert_eq!(decodes(&person).await, Ok(()), "what the daemon serves as {fixture} decodes as C2's shape");
        }
    }
    .boxed()
}

/// The station a scenario moves a session to, away from `builder`.
const MOVED_TO: &str = "reviewer";

pub const TOOLS_FOLLOW_A_MOVE: Scenario =
    Scenario { name: "tools_follow_a_move", groups: &[KiGroup("4")], needs: &[ModuleId("D11"), ModuleId("D19"), ModuleId("D2")], run: tools_follow_a_move };

fn tools_follow_a_move<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let s = steps::spawn(&person, "mover").await;
        let holder = steps::spawn_on(&person, MOVED_TO, "holder").await;
        steps::until(&person, &s, Until::Alive).await;
        steps::until(&person, &holder, Until::Alive).await;
        let (before, served_there) = (steps::tools(d, &s).await, steps::tools(d, &holder).await);
        let tool =
            served_there.iter().find(|tool| !before.contains(tool)).unwrap_or_else(|| panic!("{MOVED_TO} serves no tool builder does not: {served_there:?}"));
        steps::move_to(&person, &s, MOVED_TO).await;
        let judged = steps::call(d, &s, tool).await;
        assert!(!matches!(judged, Answer::Refused(_)), "a call made on the list read before the move is judged against {MOVED_TO}: {judged:?}");
        assert_eq!(steps::tools(d, &s).await, served_there, "its next tool list is {MOVED_TO}'s, never only the base tools");
    }
    .boxed()
}

pub const LONG_TEXT_TRAVELS: Scenario =
    Scenario { name: "long_text_travels", groups: &[KiGroup("9")], needs: &[ModuleId("D26"), ModuleId("D5")], run: long_text_travels };

/// A megabyte of text that starts with `head`.
fn long(head: &str) -> String {
    format!("{head} {}", "x".repeat(1 << 20))
}

/// How many rows show the long text that starts with `head` as an attachment: its start, with a
/// preview that leaves the rest out.
fn attached(transcript: &SessionsTranscriptAnswer, head: &str) -> usize {
    steps::saying(transcript, &format!("{head} x"))
        .filter(|row| row.preview.as_ref().and_then(|preview| preview.omitted.as_ref()).is_some_and(|omitted| omitted.bytes.as_u64() > Some(0)))
        .count()
}

fn long_text_travels<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let sender = steps::spawn(&person, "sender").await;
        let receiver = steps::spawn(&person, "receiver").await;
        let mailed = steps::mail(d, &sender, &Address::Session(receiver.clone()), &long("mail-ledger")).await;
        assert!(!matches!(mailed, Answer::Refused(_)), "a 1 MB mail is not refused for length: {mailed:?}");
        let briefed = steps::briefed(&person, "briefed", &long("brief-ledger")).await;
        let asker = steps::spawn(&person, "asker").await;
        let ask = steps::raise_ask(d, &asker, "Which ledger lines go out tonight?").await;
        steps::answer(&person, &asker, &ask, &long("answer-ledger")).await;
        for (s, head) in [(&receiver, "mail-ledger"), (&briefed, "brief-ledger"), (&asker, "answer-ledger")] {
            let transcript = steps::transcript(&person, s).await;
            assert_eq!(attached(&transcript, head), 1, "the 1 MB {head} arrives once, as an attachment with a preview");
        }
    }
    .boxed()
}

pub const MAIL_TO_WHAT_IS_NOT_A_SESSION: Scenario = Scenario {
    name: "mail_to_what_is_not_a_session",
    groups: &[KiGroup("A")],
    needs: &[ModuleId("D26"), ModuleId("D11"), ModuleId("D7")],
    run: mail_to_what_is_not_a_session,
};

const SENDS: u64 = 50;

fn mail_to_what_is_not_a_session<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let sender = steps::spawn(&person, "sender").await;
        let removed = steps::spawn(&person, "removed").await;
        steps::end(&person, &removed).await;
        let id = sender.as_str();
        let truncated = SessionId::parse(&id[..id.len() / 2]).unwrap_or_else(|error| panic!("{error}"));
        let role = Address::Role(RoleName::parse("prs").unwrap_or_else(|error| panic!("{error}")));
        let (to_removed, to_truncated, live) = (Address::Session(removed.clone()), Address::Session(truncated), sender.to_string());
        for _ in 0..SENDS {
            let to_role = steps::mail(d, &sender, &role, MAIL).await;
            assert!(!matches!(to_role, Answer::Refused(_)), "a role send is delivered or waits for a holder: {to_role:?}");
            let gone = steps::mail(d, &sender, &to_removed, MAIL).await;
            assert!(
                matches!(&gone, Answer::Refused(Refusal { kind: RefusalKind::Gone | RefusalKind::Unknown { .. }, .. })),
                "a removed id is refused with its reason: {gone:?}"
            );
            let unknown = steps::mail(d, &sender, &to_truncated, MAIL).await;
            let names_live = matches!(&unknown, Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, .. }) if closest.contains(&live));
            assert!(names_live, "a truncated id is refused as unknown, naming the live session closest to it: {unknown:?}");
        }
        let groups = steps::log_groups(&person).await;
        let counted = groups.iter().filter(|group| group.count.as_u64() == Some(SENDS)).count();
        assert_eq!(counted, 2, "each bad id's {SENDS} refusals are one log group with a count: {groups:?}");
    }
    .boxed()
}

pub const REVIVE_AND_MOVE_THROUGH_DELIVERY: Scenario = Scenario {
    name: "revive_and_move_through_delivery",
    groups: &[KiGroup("C")],
    needs: &[ModuleId("D32"), ModuleId("D5"), ModuleId("D11")],
    run: revive_and_move_through_delivery,
};

fn revive_and_move_through_delivery<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let s = steps::spawn(&person, "builder").await;
        steps::until(&person, &s, Until::Alive).await;
        steps::commands_hold(d, 0);
        d.program(0).play(vec![Step::Run("make build".to_owned())]);
        steps::prompt(&person, &s, "build the refund step").await;
        steps::until(&person, &s, Until::Running).await;
        let delivered = d.program(0).deliveries().len();
        steps::move_to(&person, &s, MOVED_TO).await;
        let moved = d.program(0).deliveries().split_off(delivered);
        assert!(matches!(moved.as_slice(), [Delivery { mode: Mode::Queue, .. }]), "the move's prompt is queued behind the running turn: {moved:?}");

        let resting = steps::spawn(&person, "resting").await;
        steps::until(&person, &resting, Until::Alive).await;
        steps::rest(&person, &resting).await;
        steps::until(&person, &resting, Until::Resting).await;
        let inputs = steps::launch_inputs(d, &resting).await;
        for input in &inputs {
            d.world(0).files.remove(input).await.unwrap_or_else(|error| panic!("{}: {error}", input.display()));
        }
        let launched = d.program(0).launches().len();
        steps::revive(&person, &resting).await;
        d.clock().advance(Duration::from_mins(15));
        match d.program(0).launches().len() - launched {
            0 => {
                let parked = steps::transcript(&person, &resting).await;
                let why = parked.status_line.clone().flatten().unwrap_or_default();
                assert!(parked.status == Some(ConversationGlanceStatus::Waiting) && !why.is_empty(), "unrevived, it is parked with its reason: {parked:?}");
            }
            1 => {
                for input in &inputs {
                    assert!(d.world(0).files.read(input).await.is_ok(), "revived, its launch input {} is written again", input.display());
                }
            }
            relaunched => panic!("{resting} relaunched {relaunched} times: a revive that cannot launch waits, with no retry loop"),
        }
    }
    .boxed()
}

pub const TRACER: Scenario =
    Scenario { name: "tracer", groups: &[], needs: &[ModuleId("D2"), ModuleId("D3"), ModuleId("D5"), ModuleId("D8"), ModuleId("R2")], run: tracer };

const ASKED: &str = "what does the echo tool say?";
const REPLIED: &str = "let me ask it";
/// The tracer's tool as an MCP client names it: its id with `.` as `_`.
const ECHO: &str = "tracer_echo";

/// The tracer bullet: the person's words reach the session's program and its rows come back over
/// the wire, and one tool call travels as the session, through the endpoint its helper relays to,
/// to the runtime, the tool and back.
fn tracer<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let session = steps::spawn(&person, "tracer").await;
        let mut board = person.board().await.unwrap_or_else(|error| panic!("the board stream: {error}"));
        let shown = board.next().await.unwrap_or_else(|error| panic!("the board stream: {error}"));
        let listed = shown.into_iter().flat_map(|board| &board.stations).flat_map(|station| &station.sessions).any(|shown| shown.id == session.as_str());
        assert!(listed, "the board the app follows lists the new session");

        d.program(0).play(vec![Step::Say(REPLIED.to_owned())]);
        steps::prompt(&person, &session, ASKED).await;
        let rows = transcript_once(&person, &session, |rows| steps::mentions(rows, REPLIED) > 0).await;
        assert_eq!(steps::mentions(&rows, ASKED), 1, "the person's words come back once: {rows:?}");
        assert_eq!(steps::mentions(&rows, REPLIED), 1, "the program's answer comes back once: {rows:?}");
        transcript_once(&person, &session, |rows| rows.status == Some(ConversationGlanceStatus::Idle)).await;

        let launched = d.program(0).launches();
        let [plan] = launched.as_slice() else { panic!("one session, one launch: {launched:?}") };
        let agent = as_agent(plan);
        let listed = mcp(&agent, json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" })).await;
        let names: Vec<&str> = listed["result"]["tools"].as_array().into_iter().flatten().filter_map(|tool| tool["name"].as_str()).collect();
        assert_eq!(names, [ECHO], "the session is served the tracer's tool");
        let called = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": ECHO, "arguments": { "said": "ping" } } });
        let answer = mcp(&agent, called).await;
        let text = answer["result"]["content"][0]["text"].as_str().unwrap_or_default();
        assert_eq!(answer["result"]["isError"], json!(false), "the call is admitted, allowed and run: {answer}");
        assert!(text.contains("ping"), "the tool's answer comes back to the agent: {answer}");
    }
    .boxed()
}

/// The transcript once it `shows` what a scenario waits for. The conversation's task writes its rows
/// and settles its turns on its own task, so each look first lets it run.
async fn transcript_once(person: &tend_client::Client, s: &SessionId, shows: impl Fn(&SessionsTranscriptAnswer) -> bool) -> SessionsTranscriptAnswer {
    let mut rows = steps::transcript(person, s).await;
    for _ in 0..1_000 {
        if shows(&rows) {
            return rows;
        }
        tokio::task::yield_now().await;
        rows = steps::transcript(person, s).await;
    }
    panic!("{s}'s transcript never showed what the scenario waits for: {rows:?}")
}

/// The client the session's helper holds: on the socket and with the credential its launch hands it.
fn as_agent(plan: &LaunchPlan) -> tend_client::Client {
    let socket = plan.mcp.args.iter().skip_while(|arg| *arg != "--socket").nth(1).unwrap_or_else(|| panic!("the helper names no socket: {plan:?}"));
    let credential = plan.mcp.env.get("TEND_SESSION_TOKEN").unwrap_or_else(|| panic!("the launch hands the helper no credential: {plan:?}"));
    tend_client::Client::for_session(socket, credential).unwrap_or_else(|error| panic!("{error}"))
}

/// One MCP message, as the helper relays it, and the daemon's answer.
async fn mcp(agent: &tend_client::Client, message: serde_json::Value) -> serde_json::Value {
    match agent.mcp(&message.to_string()).await {
        Ok(McpPosted::Answer(answer)) => serde_json::from_str(&answer).unwrap_or_else(|error| panic!("{answer}: {error}")),
        posted => panic!("{message} was not answered: {posted:?}"),
    }
}

/// The named scenarios, in the order of the card.
pub const ALL: &[&Scenario] = &[
    &STOP_DURING_MAIL_DELIVERY,
    &ASK_ANSWERED_FROM_HOME_ACROSS_TWO_DAEMONS,
    &END_FREES_EVERYTHING,
    &CANCEL_TABLE,
    &HANDOVER_MID_TURN,
    &C2_ROUND_TRIP,
    &TOOLS_FOLLOW_A_MOVE,
    &LONG_TEXT_TRAVELS,
    &MAIL_TO_WHAT_IS_NOT_A_SESSION,
    &REVIVE_AND_MOVE_THROUGH_DELIVERY,
    &TRACER,
];

/// The real-process lane's modules: R2's binary, the helper, boot and the handover.
pub const HANDOVER_TWO_BINARIES: &[ModuleId] = &[ModuleId("R2"), ModuleId("D8"), ModuleId("D32"), ModuleId("D34")];
