#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use acceptance::{DaemonHandle, Daemons, Fakes, Harness, ModuleId, Scenario, arm};
use futures::FutureExt;
use futures::future::BoxFuture;
use tend_programs::{Guidance, Hook, LaunchPlan, McpServer, ModelChoice, Program};
use tend_wire::next::SessionId;
use tend_world::{Bytes, FakeWorld, Files, Install, World};

const HELPER: &str = "/opt/tend/helper";

/// Stands in for R2: each daemon launches one session on its program, named after its machine.
#[derive(Default)]
struct OneSessionEach {
    composed: Mutex<Vec<(String, Install)>>,
}

fn session_on(machine: &str) -> SessionId {
    (if machine == "mac" { "bold-finch" } else { "quiet-heron" }).parse().unwrap()
}

impl Harness for OneSessionEach {
    fn compose(&self, _: World, install: Install, fakes: Fakes) -> BoxFuture<'_, DaemonHandle> {
        let machine = fakes.machine.to_string();
        self.composed.lock().unwrap().push((machine.clone(), install));
        async move {
            let plan = LaunchPlan {
                cwd: PathBuf::from("/work").join(&machine),
                guidance: Guidance::tend(),
                skills: Vec::new(),
                model: ModelChoice { program: "claude-code".parse().unwrap(), model: "provider-a:large".parse().unwrap() },
                mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned(), session_on(&machine).to_string()] },
                hook: Some(Hook { command: PathBuf::from(HELPER), args: vec!["hook".to_owned()] }),
                resume: None,
            };
            let running = fakes.program.launch(plan).await.unwrap();
            DaemonHandle(Box::new(running))
        }
        .boxed()
    }
}

#[test]
fn one_composes_the_macs_daemon_and_two_adds_the_devboxs_each_on_its_own_socket() {
    let (alone, paired) = (OneSessionEach::default(), OneSessionEach::default());

    let (_one, _two) = (Daemons::one(&alone), Daemons::two(&paired));

    let machines = |h: &OneSessionEach| h.composed.lock().unwrap().iter().map(|(machine, _)| machine.clone()).collect::<Vec<_>>();
    let sockets: Vec<PathBuf> = paired.composed.lock().unwrap().iter().map(|(_, install)| install.socket.clone()).collect();
    assert_eq!((machines(&alone), machines(&paired)), (vec!["mac".to_owned()], vec!["mac".to_owned(), "devbox".to_owned()]));
    assert_ne!(sockets[0], sockets[1]);
    assert!(sockets.iter().all(|socket| socket.parent().is_some_and(|folder| folder.is_dir())));
}

#[test]
fn two_daemons_keep_one_clock_and_each_its_own_files() {
    let d = Daemons::two(&OneSessionEach::default());
    let note = PathBuf::from("/notes/standup.md");

    d.clock().advance(Duration::from_secs(90));
    futures::executor::block_on(d.world(0).files.write_atomic(&note, Bytes::from_static(b"refunds"))).unwrap();

    assert_eq!(d.world(0).world.clock.wall(), d.world(1).world.clock.wall());
    assert_ne!(d.world(1).world.clock.wall(), FakeWorld::START);
    assert!(futures::executor::block_on(d.world(1).files.read(&note)).is_err());
}

#[test]
fn a_sessions_program_is_the_one_its_daemon_launched_it_on() {
    let d = Daemons::two(&OneSessionEach::default());

    let launched = d.program(&session_on("devbox")).launches();

    assert_eq!(launched.iter().map(|plan| plan.cwd.clone()).collect::<Vec<_>>(), [PathBuf::from("/work/devbox")]);
}

#[test]
#[should_panic(expected = "no daemon has launched calm-otter")]
fn a_session_no_daemon_launched_has_no_program() {
    let d = Daemons::one(&OneSessionEach::default());

    d.program(&"calm-otter".parse().unwrap());
}

#[test]
#[should_panic(expected = "this scenario has 1 daemon(s), not 2")]
fn a_one_daemon_scenario_has_no_second_client() {
    let d = Daemons::one(&OneSessionEach::default());

    d.client(1);
}

static PROBED: AtomicUsize = AtomicUsize::new(0);

fn probe(d: &mut Daemons) -> BoxFuture<'_, ()> {
    async move {
        let launched = d.program(&session_on("devbox")).launches().len();
        PROBED.fetch_add(launched, Ordering::SeqCst);
    }
    .boxed()
}

const PROBE: Scenario = Scenario { name: "probe", groups: &[], needs: &[ModuleId("D5")], run: probe };

#[test]
fn an_armed_scenario_runs_on_the_daemons_its_harness_composes_and_an_unarmed_one_does_not() {
    let h = OneSessionEach::default();

    arm(&PROBE, Daemons::two, Some(&h), &[]);
    arm(&PROBE, Daemons::two, Some(&h), &[ModuleId("D5")]);

    assert_eq!(PROBED.load(Ordering::SeqCst), 1);
}

#[test]
#[should_panic(expected = "probe is armed, but no harness composes R2")]
fn an_armed_scenario_with_no_harness_fails() {
    arm(&PROBE, Daemons::one, None, &[ModuleId("D5")]);
}
