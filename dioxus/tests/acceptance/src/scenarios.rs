//! The scenarios, each written from its known-issues group's invariant (`known-issues.md`, the
//! oracle) and named for what it proves.

use std::path::Path;
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_programs::record::Traffic;
use tend_programs::{LaunchPlan, Program, ProgramEvent, Resume, Step};
use tend_repo::{Remote, Repo};
use tend_wire::r#gen::sessions;
use tend_wire::r#gen::types::{SessionsAwaitInputSessionUntil as Until, SessionsShowInput};
use tend_world::{RefName, Script};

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
        steps::mail(d, &sender, &receiver, MAIL).await;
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
        let hook = d.program(0).launches().into_iter().find_map(|plan| plan.hook).unwrap_or_else(|| panic!("{s} is alive with no launch that has a hook"));
        d.world(0).processes.script(hook.command, Script::Runs);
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

/// The named scenarios, in the order of the card.
pub const ALL: &[&Scenario] =
    &[&STOP_DURING_MAIL_DELIVERY, &ASK_ANSWERED_FROM_HOME_ACROSS_TWO_DAEMONS, &END_FREES_EVERYTHING, &CANCEL_TABLE, &HANDOVER_MID_TURN, &C2_ROUND_TRIP];

/// The real-process lane's modules: R2's binary, the helper, boot and the handover.
pub const HANDOVER_TWO_BINARIES: &[ModuleId] = &[ModuleId("R2"), ModuleId("D8"), ModuleId("D32"), ModuleId("D34")];
