//! The scenarios, each written from its known-issues group's invariant (`known-issues.md`, the
//! oracle) and named for what it proves.

use std::future::Future;
use std::path::Path;
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use serde_json::json;
use tend_programs::record::Traffic;
use tend_programs::{Delivery, LaunchPlan, Mode, ModelRefusal, Program, ProgramEvent, Resume, Step, WindowName};
use tend_repo::{Remote, Repo};
use tend_wire::Procedure;
use tend_wire::r#gen::sessions;
use tend_wire::r#gen::types::NoInput;
use tend_wire::r#gen::types::{ConversationGlanceStatus, SessionsAwaitInputSessionUntil as Until, SessionsShowInput, SessionsTranscriptAnswer};
use tend_wire::next::{self as next, Answer, Refusal, RefusalKind, SessionId};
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
        steps::commands_hold(d, 0);
        steps::mail(d, &sender, &receiver, MAIL).await;
        steps::until(&person, &receiver, Until::Running).await;
        steps::stop(&person, &receiver).await;
        steps::until(&person, &receiver, Until::Resting).await;
        d.clock().advance(Duration::from_mins(15));
        // D26's note to the sender lands after the clock moves, inside no call.
        let heard = transcript_once(&person, &sender, |rows| steps::mentions(rows, receiver.as_str()) > 0).await;
        let received = steps::transcript(&person, &receiver).await;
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
        // The answer lands once its Undo is over, inside no call.
        let heard = transcript_once(&devbox, &asker, |rows| steps::mentions(rows, "Nightly") > 0).await;
        assert_eq!(steps::mentions(&heard, "Nightly"), 1, "the answer lands once across the redial");
        assert!(steps::open_asks(&home).await.iter().all(|(_, open)| open.id != ask), "the answered ask leaves Home's asks");

        let again = steps::raise_ask(d, &asker, "And the weekly ones?").await;
        let answering = tend_wire::next::Answering {
            ask: tend_wire::next::AskId::parse(&again).unwrap_or_else(|error| panic!("{error}")),
            values: vec!["Weekly".to_owned()],
        };
        home.call::<tend_wire::next::AsksAnswer>(&answering)
            .await
            .unwrap_or_else(|error| panic!("the app's answer did not reach the machine that raised the ask: {error}"));
        d.clock().advance(Duration::from_secs(60));
        let heard = transcript_once(&devbox, &asker, |rows| steps::mentions(rows, "Weekly") > 0).await;
        assert_eq!(steps::mentions(&heard, "Weekly"), 1, "the app's answer lands on the machine that raised the ask");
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
        steps::configure(&person, steps::BUILDER, "repository", serde_json::json!(remote.as_str())).await;
        let s = steps::spawn(&person, "builder").await;
        let clone = d.repo().ensure(&remote).await.unwrap_or_else(|error| panic!("{error:?}"));
        let worktrees = d.repo().worktrees(&clone).await.unwrap_or_else(|error| panic!("{error:?}"));
        let (worktree, branch) = worktrees.first().unwrap_or_else(|| panic!("{s} holds no worktree"));
        let unsent = d.repo().commit(worktree).unwrap_or_else(|error| panic!("{error:?}"));
        steps::end(&person, &s).await;
        let archive = RefName::parse(&format!("refs/tend/archive/{s}/{branch}")).unwrap_or_else(|error| panic!("{error}"));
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
    needs: &[ModuleId("D3"), ModuleId("D10"), ModuleId("D23"), ModuleId("D24"), ModuleId("D28"), ModuleId("D30"), ModuleId("D33")],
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
        ModuleId("D34"),
    ],
    run: c2_round_trip,
};

/// What the round trip's calls read about: the session it spawned, which asked the person once,
/// the machine its daemon runs on, and a session whose model hit a usage limit.
pub struct Round {
    pub session: SessionId,
    pub machine: String,
    pub limited: SessionId,
}

/// What the daemon serves of a C2 fixture's shape: the fixture's file name and a call that decodes
/// the served answer as that shape. A procedure joins once the daemon serves it.
type Served = (&'static str, for<'a> fn(&'a tend_client::Client, &'a Round) -> BoxFuture<'a, Result<(), String>>);

pub const SERVED: &[Served] = &[
    ("listed-setting.json", |person, _| decodes::<next::SettingsList>(person, NoInput {})),
    ("machine-link.json", |person, _| decodes::<next::MachinesLinks>(person, NoInput {})),
    ("link-state.json", |person, _| decodes::<next::MachinesLinks>(person, NoInput {})),
    ("storage-line.json", |person, _| decodes::<next::SessionsStorage>(person, NoInput {})),
    ("template.json", |person, _| decodes::<next::TemplatesList>(person, NoInput {})),
    ("garden.json", |person, _| decodes::<next::GardensList>(person, NoInput {})),
    ("scarf-info.json", |person, _| decodes::<next::ScarvesList>(person, NoInput {})),
    ("answer.json", |person, round| {
        decodes::<next::TendiesStart>(
            person,
            next::TendyStart { garden: next::GardenId::from_static("home"), scarf: next::ScarfId::from_static("pantry"), machine: round.machine.clone() },
        )
    }),
    ("code-tendy.json", |person, _| decodes::<next::TendiesList>(person, NoInput {})),
    ("work-state.json", |person, round| decodes::<next::SessionsState>(person, next::SessionOf { session: round.session.clone() })),
    ("landing.json", |person, round| decodes::<next::SessionsLanded>(person, next::SessionOf { session: round.session.clone() })),
    ("view.json", |person, round| decodes::<next::BoardsDrawn>(person, next::BoardOf { board: next::Subject::Agent(round.session.clone()) })),
    ("hand.json", |person, round| decodes::<next::BoardsPresence>(person, next::BoardOf { board: next::Subject::Agent(round.session.clone()) })),
    ("filter.json", |person, _| filter(person)),
    ("ask.json", |person, _| decodes::<next::AsksList>(person, NoInput {})),
    ("answered.json", |person, _| answered(person)),
    ("refusal-record.json", |person, _| decodes::<next::RefusalsList>(person, NoInput {})),
    ("hold-line.json", |person, _| held(person)),
    ("usage-limit-note.json", |person, round| usage_limit_note(person, &round.limited)),
];

/// Calls `P` with `input`; the client hands back its answer decoded as `P`'s C2 shape, or why not.
fn decodes<'a, P: Procedure>(person: &'a tend_client::Client, input: P::Input) -> BoxFuture<'a, Result<(), String>>
where
    P::Input: Send + Sync + 'a,
{
    async move { person.call::<P>(&input).await.map(drop).map_err(|error| format!("{}: {error}", P::NAME)) }.boxed()
}

/// Home's filter as it was saved, read back whole.
fn filter(person: &tend_client::Client) -> BoxFuture<'_, Result<(), String>> {
    async move {
        let filter = next::Filter { text: "heron".to_owned(), clauses: Default::default(), options: Default::default() };
        decodes::<next::BoardsSaveFilter>(person, next::BoardFilter { board: next::Subject::Home, filter: filter.clone() }).await?;
        let read = person.call::<next::BoardsFilter>(&next::FilterOf { board: next::Subject::Home }).await.map_err(|error| error.to_string())?;
        (read == Some(filter)).then_some(()).ok_or_else(|| format!("Home's filter read back as {read:?}"))
    }
    .boxed()
}

/// The note `limited`'s transcript carries for its usage limit, read as C2's shape.
fn usage_limit_note<'a>(person: &'a tend_client::Client, limited: &'a SessionId) -> BoxFuture<'a, Result<(), String>> {
    async move {
        let note = |transcript: &SessionsTranscriptAnswer| {
            let rows = transcript.items.iter().flatten();
            rows.filter_map(|row| row.item.detail.as_ref()?.get(next::UsageLimitNote::DETAIL).cloned()).next()
        };
        let transcript = transcript_once(person, limited, |transcript| note(transcript).is_some()).await;
        let note = note(&transcript).ok_or("no usage-limit note was written")?;
        serde_json::from_value::<next::UsageLimitNote>(note).map(drop).map_err(|error| error.to_string())
    }
    .boxed()
}

/// The person's answer to the first ask open here, as D27 stamped it.
fn answered(person: &tend_client::Client) -> BoxFuture<'_, Result<(), String>> {
    async move {
        let open = person.call::<next::AsksList>(&NoInput {}).await.map_err(|error| error.to_string())?;
        let ask = open.first().ok_or("no ask is open to answer")?;
        let values = ask.questions.iter().map(|_| "Linear".to_owned()).collect();
        decodes::<next::AsksAnswer>(person, next::Answering { ask: ask.id.clone(), values }).await
    }
    .boxed()
}

/// The update hold's first line.
fn held(person: &tend_client::Client) -> BoxFuture<'_, Result<(), String>> {
    async move {
        let mut hold = person.update_hold().await.map_err(|error| error.to_string())?;
        hold.next().await.map_err(|error| error.to_string())?.map(drop).ok_or_else(|| "the hold ended before its first line".to_owned())
    }
    .boxed()
}

fn c2_round_trip<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../crates/tend-wire/fixtures/next");
        let listed = std::fs::read_dir(&fixtures).unwrap_or_else(|error| panic!("{}: {error}", fixtures.display()));
        let names: Vec<String> = listed.flatten().map(|entry| entry.file_name().to_string_lossy().into_owned()).collect();
        for name in &names {
            assert!(SERVED.iter().any(|(fixture, _)| fixture == name), "no procedure serves {name}");
        }
        let session = steps::spawn(&person, "asker").await;
        steps::until(&person, &session, Until::Alive).await;
        steps::raise_ask(d, &session, "Which source wins?").await;
        let limited = steps::spawn(&person, "limited").await;
        steps::until(&person, &limited, Until::Alive).await;
        let window = WindowName::parse("five_hour").unwrap_or_else(|error| panic!("{error}"));
        d.program(0).play(vec![Step::Refused(ModelRefusal::Spent { window, resets: None, reason: Some("Usage limit reached".to_owned()) })]);
        steps::prompt(&person, &limited, "keep going").await;
        let round = Round { session, machine: d.machine(0).to_string(), limited };
        for (fixture, decodes) in SERVED {
            assert_eq!(decodes(&person, &round).await, Ok(()), "what the daemon serves as {fixture} decodes as C2's shape");
        }
    }
    .boxed()
}

/// The station a scenario moves a session to, away from `builder`: the tracer's, whose one tool runs
/// on any input, so a call made after the move answers as it is judged.
const MOVED_TO: &str = "tracer";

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
    Scenario { name: "long_text_travels", groups: &[KiGroup("9")], needs: &[ModuleId("D26"), ModuleId("D5"), ModuleId("D27")], run: long_text_travels };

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
        let mailed = steps::mail(d, &sender, &receiver, &long("mail-ledger")).await;
        assert!(!matches!(mailed, Answer::Refused(_)), "a 1 MB mail is not refused for length: {mailed:?}");
        let briefed = steps::briefed(&person, "briefed", &long("brief-ledger")).await;
        let asker = steps::spawn(&person, "asker").await;
        let ask = steps::raise_ask(d, &asker, "Which ledger lines go out tonight?").await;
        steps::answer(&person, &asker, &ask, &long("answer-ledger")).await;
        // The answer waits out its Undo before it goes to the asker.
        d.clock().advance(Duration::from_secs(60));
        for (s, head) in [(&receiver, "mail-ledger"), (&briefed, "brief-ledger"), (&asker, "answer-ledger")] {
            let transcript = transcript_once(&person, s, |rows| attached(rows, head) > 0).await;
            assert_eq!(attached(&transcript, head), 1, "the 1 MB {head} arrives once, as an attachment with a preview");
        }
    }
    .boxed()
}

pub const MAIL_TO_A_SESSION_THAT_IS_NOT_THERE: Scenario = Scenario {
    name: "mail_to_a_session_that_is_not_there",
    groups: &[KiGroup("A")],
    needs: &[ModuleId("D26"), ModuleId("D11"), ModuleId("D7")],
    run: mail_to_a_session_that_is_not_there,
};

const SENDS: u64 = 50;

fn mail_to_a_session_that_is_not_there<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let sender = steps::spawn(&person, "sender").await;
        let removed = steps::spawn(&person, "removed").await;
        steps::end(&person, &removed).await;
        let id = sender.as_str();
        let (truncated, live) = (SessionId::parse(&id[..id.len() / 2]).unwrap_or_else(|error| panic!("{error}")), sender.to_string());
        for _ in 0..SENDS {
            let gone = steps::mail(d, &sender, &removed, MAIL).await;
            assert!(matches!(&gone, Answer::Refused(Refusal { kind: RefusalKind::Gone, .. })), "a removed id is refused as gone: {gone:?}");
            let unknown = steps::mail(d, &sender, &truncated, MAIL).await;
            let names_live = matches!(&unknown, Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, .. }) if closest.contains(&live));
            assert!(names_live, "a truncated id is refused as unknown, naming the live session closest to it: {unknown:?}");
        }
        let groups = steps::log_groups(&person).await;
        let counted = groups.iter().filter(|group| group.count.as_u64() == Some(SENDS)).count();
        assert_eq!(counted, 2, "each bad id's {SENDS} refusals are one log group with a count: {groups:?}");
    }
    .boxed()
}

pub const MAIL_BOTH_WAYS_BETWEEN_MACHINES: Scenario = Scenario {
    name: "mail_both_ways_between_machines",
    groups: &[KiGroup("2"), KiGroup("6")],
    needs: &[ModuleId("D26"), ModuleId("D10"), ModuleId("D16"), ModuleId("R2")],
    run: mail_both_ways_between_machines,
};

/// How often Home's courier collects the mail a linked machine holds for it (D26's `COLLECT_EVERY`).
const COLLECTED_EVERY: Duration = Duration::from_secs(5);

fn mail_both_ways_between_machines<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let (home, devbox) = (d.client(0), d.client(1));
        let planner = steps::spawn(&home, "planner").await;
        let worker = steps::spawn(&devbox, "worker").await;
        // Home reads the devbox's sessions as the devbox's board moves, inside no call.
        let mailed = answered_once(|| steps::mail(d, &planner, &worker, "the plan is ready"), |answer| !is_unknown(answer)).await;
        assert!(matches!(mailed, Answer::Done(_)), "Home's mail to a devbox session is forwarded and delivered: {mailed:?}");
        let received = transcript_once(&devbox, &worker, |rows| steps::mentions(rows, "the plan is ready") > 0).await;
        assert_eq!(steps::mentions(&received, "the plan is ready"), 1, "it arrives once, in the devbox session's conversation");
        // The devbox hands mail up only to a Home that has collected from it.
        let handed = answered_once(
            || {
                d.clock().advance(COLLECTED_EVERY);
                steps::mail(d, &worker, &planner, "the tests pass")
            },
            |answer| !is_unknown(answer),
        )
        .await;
        assert!(matches!(handed, Answer::Queued(_)), "the devbox holds mail for a Home session until Home collects it: {handed:?}");
        d.clock().advance(COLLECTED_EVERY);
        let heard = transcript_once(&home, &planner, |rows| steps::mentions(rows, "the tests pass") > 0).await;
        d.clock().advance(COLLECTED_EVERY);
        let heard_again = transcript_once(&home, &planner, |rows| steps::mentions(rows, "the tests pass") > 0).await;
        assert_eq!(steps::mentions(&heard, "the tests pass"), 1, "the handed-up mail reaches the Home session");
        assert_eq!(steps::mentions(&heard_again, "the tests pass"), 1, "once, though Home collects again");
        assert_eq!(steps::mentions(&heard, worker.as_str()), 1, "signed from Home's own record of its sender");
    }
    .boxed()
}

fn is_unknown(answer: &Answer) -> bool {
    matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Unknown { .. }, .. }))
}

/// What `ask` answers once `done` accepts it, asked again after the tasks it waits on run.
async fn answered_once<T: std::fmt::Debug, F: Future<Output = T>>(ask: impl Fn() -> F, done: impl Fn(&T) -> bool) -> T {
    let mut answer = ask().await;
    for _ in 0..1_000 {
        if done(&answer) {
            return answer;
        }
        tokio::task::yield_now().await;
        answer = ask().await;
    }
    panic!("never answered what the scenario waits for: {answer:?}")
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
        steps::commands_run(d, 0);
        let program = d.program(0);
        transcript_once(&person, &s, |rows| rows.status == Some(ConversationGlanceStatus::Idle)).await;
        assert_eq!(program.deliveries().len(), delivered, "the move's words reach the program neither while its turn runs nor when it ends");
        steps::prompt(&person, &s, "what next?").await;
        transcript_once(&person, &s, |rows| program.deliveries().len() > delivered && rows.status == Some(ConversationGlanceStatus::Idle)).await;
        // The fake takes a prompt only between turns, so one prompt and nothing else shows nothing came mid-turn.
        let moved = program.deliveries().split_off(delivered);
        let next_turn = matches!(moved.as_slice(), [Delivery { mode: Mode::Prompt, text, .. }] if text.starts_with("The person changed your scarf") && text.ends_with("what next?"));
        assert!(next_turn, "the move's words go once, first in the next real turn: {moved:?}");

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
        let session = steps::spawn_on(&person, "tracer", "tracer").await;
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
        let agent = steps::as_agent(plan);
        let listed = steps::mcp(&agent, json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" })).await;
        let names: Vec<&str> = listed["result"]["tools"].as_array().into_iter().flatten().filter_map(|tool| tool["name"].as_str()).collect();
        assert_eq!(
            names,
            [
                ECHO,
                "code_save",
                "code_list",
                "code_get",
                "code_remove",
                "code_run",
                "monitors_add",
                "monitors_list",
                "monitors_remove",
                "safety_propose",
                "knit_propose"
            ],
            "the session is served the tracer's tool, saved code, the monitors and the proposals every agent holds"
        );
        let called = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": ECHO, "arguments": { "said": "ping" } } });
        let answer = steps::mcp(&agent, called).await;
        let text = answer["result"]["content"][0]["text"].as_str().unwrap_or_default();
        assert_eq!(answer["result"]["isError"], json!(false), "the call is admitted, allowed and run: {answer}");
        assert!(text.contains("ping"), "the tool's answer comes back to the agent: {answer}");

        let program = "async (tools, args) => (await tools.tracer_echo({ said: args.said })).result";
        let save = json!({ "name": "code_save", "arguments": { "name": "echo-back", "kind": "program", "source": program } });
        let saved = steps::mcp(&agent, json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": save })).await;
        assert_eq!(saved["result"]["isError"], json!(false), "the session saves a program: {saved}");
        let run = json!({ "name": "code_run", "arguments": { "name": "echo-back", "args": { "said": "pong" } } });
        let ran = steps::mcp(&agent, json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": run })).await;
        let text = ran["result"]["content"][0]["text"].as_str().unwrap_or_default();
        assert_eq!(ran["result"]["isError"], json!(false), "the saved program runs as the session: {ran}");
        assert!(text.contains("pong") && text.contains("tracer.echo"), "its result and log come back: {ran}");
    }
    .boxed()
}

/// The transcript once it `shows` what a scenario waits for. The conversation's task writes its rows
/// and settles its turns on its own task, so each look first lets it run.
async fn transcript_once(person: &tend_client::Client, s: &SessionId, shows: impl Fn(&SessionsTranscriptAnswer) -> bool) -> SessionsTranscriptAnswer {
    answered_once(|| steps::transcript(person, s), shows).await
}

pub const AUTOMATIONS_OFF_START_NOTHING: Scenario = Scenario {
    name: "automations_off_start_nothing",
    groups: &[],
    needs: &[ModuleId("D3"), ModuleId("D13"), ModuleId("D24"), ModuleId("R2")],
    run: automations_off_start_nothing,
};

/// How often a code Tendy ticks (R2's `every`).
const TICKS_EVERY: Duration = Duration::from_secs(60);

/// How many sessions were started on the stand-in's review brief.
fn reviews(d: &Daemons<'_>) -> usize {
    d.program(0).deliveries().iter().filter(|delivery| delivery.text.contains(steps::REVIEW)).count()
}

/// What the stand-in's last start answered, once it has ticked.
async fn review_answered(d: &Daemons<'_>) -> Option<String> {
    d.world(0).files.read(Path::new(steps::REVIEWED)).await.map(|said| String::from_utf8_lossy(&said).into_owned()).ok()
}

/// Brian's ruling (2026-11-02): automations stay off on the Rust daemon while the TS daemon reviews
/// and fixes the same pull requests. A station that would start a review on each tick starts
/// nothing while Home's switch is off, written down as off; turned on, the held review starts once.
fn automations_off_start_nothing<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let listed = person.call::<next::SettingsList>(&NoInput {}).await.unwrap_or_else(|error| panic!("settings.list: {error}"));
        let switch = listed.iter().find(|listed| listed.setting.id.as_str() == "automations.run").map(|listed| (listed.setting.value.clone(), listed.chosen));
        assert_eq!(switch, Some((json!("off"), true)), "Settings shows the switch written down as off: {listed:?}");
        steps::start_tendy(d, steps::REVIEWS).await;
        // Each look passes a second on the clock, so the Tendy's tick comes, and reads its Tendies
        // over the wire, so the daemon's tasks run between looks.
        let looked = || async {
            d.clock().advance(Duration::from_secs(1));
            person.call::<next::TendiesList>(&NoInput {}).await.unwrap_or_else(|error| panic!("tendies.list: {error}"));
            review_answered(d).await
        };
        let held = answered_once(looked, Option::is_some).await;
        assert_eq!(held.as_deref(), Some("Automations are off"), "the tick that would review is held");
        assert_eq!(reviews(d), 0, "while automations are off, it starts nothing");

        steps::configure(&person, "automations", "run", json!("on")).await;
        answered_once(looked, |said| said.as_deref() == Some("started")).await;
        assert_eq!(reviews(d), 1, "turned on, the held review starts");
        d.clock().advance(TICKS_EVERY);
        for _ in 0..10 {
            person.call::<next::TendiesList>(&NoInput {}).await.unwrap_or_else(|error| panic!("tendies.list: {error}"));
        }
        assert_eq!(reviews(d), 1, "once, however often it ticks again");
    }
    .boxed()
}

pub const COMMENTS_REACH_THEIR_AGENT: Scenario = Scenario {
    name: "comments_reach_their_agent",
    groups: &[KiGroup("25"), KiGroup("2")],
    needs: &[ModuleId("D21"), ModuleId("D26"), ModuleId("D31"), ModuleId("T16")],
    run: comments_reach_their_agent,
};

fn comments_reach_their_agent<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let s = steps::spawn(&person, "pager").await;
        steps::until(&person, &s, Until::Alive).await;
        let drawn = steps::draw_report(d, &s).await;
        assert!(matches!(drawn, Answer::Done(_)), "the agent's page was not drawn: {drawn:?}");
        assert_eq!(steps::pages(&person, &s).await, ["report"], "the person's app reads the page the agent drew");
        steps::comment(&person, &s, "report", "#total", "42", "Is this net of refunds?").await;
        let heard = transcript_once(&person, &s, |rows| steps::mentions(rows, "Is this net of refunds?") > 0).await;
        assert_eq!(steps::mentions(&heard, "Is this net of refunds?"), 1, "the comment reaches its agent once, as one message");
        let threads = steps::threads(&person, &s).await;
        let [thread] = threads.as_slice() else { panic!("one comment keeps one thread: {threads:?}") };
        assert_eq!((thread.element.as_str(), thread.resolved), ("#total", false));
        let replied = steps::reply(d, &s, &thread.id, "Net, yes").await;
        assert!(matches!(replied, Answer::Done(_)), "the agent's reply was not kept: {replied:?}");
        let replies: Vec<_> = steps::threads(&person, &s).await.into_iter().flat_map(|kept| kept.replies).map(|r| (r.from, r.body)).collect();
        assert_eq!(replies, [(next::Hand::Session(s.clone()), "Net, yes".to_owned())], "the agent's reply shows on its thread as its own");
        steps::resolve(&person, &thread.id).await;
        assert!(steps::threads(&person, &s).await.iter().all(|kept| kept.resolved), "a resolved thread stays resolved");
    }
    .boxed()
}

pub const THE_HEADERS_VERBS_REACH_THE_SESSION: Scenario = Scenario {
    name: "the_headers_verbs_reach_the_session",
    groups: &[KiGroup("4")],
    needs: &[ModuleId("D11"), ModuleId("D6"), ModuleId("D2")],
    run: the_headers_verbs_reach_the_session,
};

/// What the person's header reads of `s`.
async fn hosting(person: &tend_client::Client, s: &SessionId) -> next::SessionHosting {
    person.call::<next::SessionsHosting>(&next::SessionOf { session: s.clone() }).await.unwrap_or_else(|error| panic!("sessions.hosting: {error}"))
}

fn the_headers_verbs_reach_the_session<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let person = d.client(0);
        let s = steps::spawn(&person, "header").await;
        steps::until(&person, &s, Until::Alive).await;
        let read = hosting(&person, &s).await;
        assert!(read.alive && read.pinned.is_none() && read.identity_revision == 0, "{read:?}");
        assert_eq!(read.ladders, ["agents"], "the header offers the ladders the scarf's fence lets a pin name");

        let renamed = |name: &str, revision: u64| tend_wire::r#gen::types::SessionsRenameInput {
            id: s.to_string(),
            expected_identity_revision: revision.into(),
            display_name: name.to_owned(),
            subtitle: None,
            refs: None,
        };
        person.call::<sessions::Rename>(&renamed("Refund builder", 0)).await.unwrap_or_else(|error| panic!("sessions.rename: {error}"));
        let stale = person.call::<sessions::Rename>(&renamed("Someone else's", 0)).await;
        assert!(stale.is_err(), "a rename from a stale revision landed");
        let read = hosting(&person, &s).await;
        assert_eq!((read.display_name.as_str(), read.identity_revision), ("Refund builder", 1));

        let pin = tend_wire::r#gen::types::SessionsPinInput { id: s.to_string(), ladder: "agents".to_owned() };
        person.call::<sessions::Pin>(&pin).await.unwrap_or_else(|error| panic!("sessions.pin: {error}"));
        assert_eq!(hosting(&person, &s).await.pinned.as_deref(), Some("agents"));
        let unpin = tend_wire::r#gen::types::SessionsAbortInput { id: s.to_string() };
        person.call::<sessions::Unpin>(&unpin).await.unwrap_or_else(|error| panic!("sessions.unpin: {error}"));
        assert_eq!(hosting(&person, &s).await.pinned, None);

        steps::move_to(&person, &s, MOVED_TO).await;
        assert_eq!(hosting(&person, &s).await.scarf.as_str(), MOVED_TO, "the header reads the scarf the move put on it");
    }
    .boxed()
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
    &MAIL_TO_A_SESSION_THAT_IS_NOT_THERE,
    &MAIL_BOTH_WAYS_BETWEEN_MACHINES,
    &COMMENTS_REACH_THEIR_AGENT,
    &REVIVE_AND_MOVE_THROUGH_DELIVERY,
    &TRACER,
    &AUTOMATIONS_OFF_START_NOTHING,
    &THE_HEADERS_VERBS_REACH_THE_SESSION,
];

/// The real-process lane's modules: R2's binary, the helper, boot and the handover.
pub const HANDOVER_TWO_BINARIES: &[ModuleId] = &[ModuleId("R2"), ModuleId("D8"), ModuleId("D32"), ModuleId("D34")];

/// The real-process lane that pairs a phone with a daemon binary: R2's binary, D17's door and N2's line.
pub const PHONE_PAIRS_WITH_THE_BINARY: &[ModuleId] = &[ModuleId("R2"), ModuleId("D17")];

/// The real-process lane that runs a development build's daemon on its checkout's install: R2's binary.
pub const CHECKOUT_DAEMON: &[ModuleId] = &[ModuleId("R2")];

/// The real-process lane that links two daemon binaries: R2's binary, D10's link and D16's machines.
pub const LINK_TWO_BINARIES: &[ModuleId] = &[ModuleId("R2"), ModuleId("D10"), ModuleId("D16")];
