#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use acceptance::{DaemonHandle, Daemons, Fakes, Harness, ModuleId, Scenario, arm, check, check_lane, steps};
use futures::FutureExt;
use futures::future::BoxFuture;
use tend_link::{FakePipe, Lane, Pipe};
use tend_programs::{Credential, Guidance, Hook, LaunchPlan, McpServer, Program, Route};
use tend_repo::{FakeRepo, Remote, Repo};
use tend_world::{Bytes, Clock, Command, FakeWorld, Files, Ids, Install, World};

const HELPER: &str = "/opt/tend/helper";

/// What one daemon was composed on.
struct Composed {
    machine: String,
    world: World,
    install: Install,
    pipe: FakePipe,
    repo: FakeRepo,
}

/// Stands in for R2: each daemon launches one session on its program, in a folder named after its
/// machine, and says when it is up and when it stops.
#[derive(Default)]
struct OneSessionEach {
    composed: Mutex<Vec<Composed>>,
    said: Arc<Mutex<Vec<String>>>,
}

/// Says its machine's daemon stopped when the daemon's handle is dropped.
struct Stops {
    machine: String,
    said: Arc<Mutex<Vec<String>>>,
}

impl Drop for Stops {
    fn drop(&mut self) {
        self.said.lock().unwrap().push(format!("{} stopped", self.machine));
    }
}

impl Harness for OneSessionEach {
    fn compose(&self, w: World, install: Install, fakes: Fakes) -> BoxFuture<'_, DaemonHandle> {
        let machine = fakes.machine.to_string();
        self.composed.lock().unwrap().push(Composed { machine: machine.clone(), world: w, install, pipe: fakes.pipe.clone(), repo: fakes.repo.clone() });
        async move {
            let plan = LaunchPlan {
                declared: Default::default(),
                cwd: PathBuf::from("/work").join(&machine),
                folder: PathBuf::from("/tend/conversations").join(&machine),
                guidance: Guidance::tend(),
                skills: Vec::new(),
                route: Route {
                    program: "claude-code".parse().unwrap(),
                    credential: Credential::Own,
                    model: Some("provider-a:large".parse().unwrap()),
                    effort: None,
                },
                mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
                hook: Some(Hook { command: PathBuf::from(HELPER), args: vec!["hook".to_owned()], env: BTreeMap::new() }),
                resume: None,
            };
            let running = fakes.program.launch(plan).await.unwrap();
            self.said.lock().unwrap().push(format!("{machine} up"));
            DaemonHandle { running: Box::new((running, Stops { machine, said: self.said.clone() })), app: "one-session-each".to_owned() }
        }
        .boxed()
    }
}

#[test]
fn one_composes_the_macs_daemon_and_two_composes_the_devboxs_before_it_each_on_its_own_socket() {
    let (alone, paired) = (OneSessionEach::default(), OneSessionEach::default());

    let (_one, _two) = (Daemons::one(&alone), Daemons::two(&paired));

    let machines = |h: &OneSessionEach| h.composed.lock().unwrap().iter().map(|composed| composed.machine.clone()).collect::<Vec<_>>();
    let sockets: Vec<PathBuf> = paired.composed.lock().unwrap().iter().map(|composed| composed.install.socket.clone()).collect();
    assert_eq!((machines(&alone), machines(&paired)), (vec!["mac".to_owned()], vec!["devbox".to_owned(), "mac".to_owned()]));
    assert_ne!(sockets[0], sockets[1]);
    assert!(sockets.iter().all(|socket| socket.parent().is_some_and(|folder| folder.is_dir())));
}

#[test]
fn two_daemons_keep_one_clock_and_each_its_own_files() {
    let h = OneSessionEach::default();
    let d = Daemons::two(&h);
    let note = PathBuf::from("/notes/standup.md");

    d.clock().advance(Duration::from_secs(90));
    futures::executor::block_on(d.world(0).files.write_atomic(&note, Bytes::from_static(b"refunds"))).unwrap();

    assert_eq!(d.world(0).world.clock.wall(), d.world(1).world.clock.wall());
    assert_ne!(d.world(1).world.clock.wall(), FakeWorld::START);
    assert!(futures::executor::block_on(d.world(1).files.read(&note)).is_err());
}

#[test]
fn a_daemons_clock_moved_by_the_scenario_wakes_what_another_daemon_sleeps_on() {
    let h = OneSessionEach::default();
    let d = Daemons::two(&h);
    let woken = d.world(1).world.timers.sleep_until(d.world(1).world.clock.now() + Duration::from_secs(60));

    d.world(0).clock.advance(Duration::from_secs(60));

    assert_eq!(woken.now_or_never(), Some(()));
    assert_ne!(d.clock().wall(), FakeWorld::START);
}

#[test]
fn every_daemon_of_a_scenario_mints_from_one_id_source() {
    let h = OneSessionEach::default();
    let d = Daemons::two(&h);

    let minted = [d.world(0).world.ids.mint(), d.world(1).world.ids.mint(), d.world(0).ids.mint(), d.world(1).ids.mint()];

    assert_eq!(minted.iter().collect::<BTreeSet<_>>().len(), minted.len());
}

#[test]
fn the_daemons_of_a_scenario_never_draw_the_same_random_bytes() {
    let h = OneSessionEach::default();
    let d = Daemons::two(&h);
    let draw = |at: usize| {
        let mut bytes = [0; 16];
        d.world(at).world.random.fill(&mut bytes);
        bytes
    };

    assert_ne!(draw(0), draw(1));
}

#[test]
fn a_scenario_scripts_the_pipe_and_the_repository_its_daemons_were_composed_on() {
    let h = OneSessionEach::default();
    let d = Daemons::two(&h);
    let remote = Remote::parse("git@example.com:tend/refunds.git").unwrap();
    d.pipe().echo(d.machine(1));
    d.repo().serve(&remote);

    let (pipe, repo) = h.composed.lock().unwrap().first().map(|composed| (composed.pipe.clone(), composed.repo.clone())).unwrap();

    assert!(futures::executor::block_on(pipe.open(d.machine(1), Lane::Control)).is_ok());
    assert_eq!(d.pipe().opened(d.machine(1)), [Lane::Control]);
    assert!(futures::executor::block_on(repo.ensure(&remote)).is_ok());
}

#[test]
fn each_daemons_sessions_run_on_its_own_program() {
    let h = OneSessionEach::default();
    let d = Daemons::two(&h);

    let launched = [0, 1].map(|at| d.program(at).launches().iter().map(|plan| plan.cwd.clone()).collect::<Vec<_>>());

    assert_eq!(launched, [[PathBuf::from("/work/mac")], [PathBuf::from("/work/devbox")]]);
}

#[test]
fn a_handover_composes_a_newcomer_on_the_machine_and_install_and_stops_the_old_daemon_once_the_newcomer_is_up() {
    let h = OneSessionEach::default();
    let mut d = Daemons::two(&h);
    let note = PathBuf::from("/notes/standup.md");
    futures::executor::block_on(d.world(1).files.write_atomic(&note, Bytes::from_static(b"refunds"))).unwrap();

    futures::executor::block_on(steps::hand_over(&mut d, 1));

    let composed = h.composed.lock().unwrap();
    assert_eq!(*h.said.lock().unwrap(), ["devbox up", "mac up", "devbox up", "devbox stopped"]);
    assert_eq!((composed[2].machine.as_str(), &composed[2].install), ("devbox", &composed[0].install));
    assert!(futures::executor::block_on(composed[2].world.files.read(&note)).is_ok(), "the newcomer runs on the devbox's own files");
    assert_eq!(d.program(1).launches().len(), 2, "the newcomer launches on the devbox's own program");
}

#[test]
fn a_command_held_at_its_hook_runs_once_the_scenario_lets_commands_run() {
    let h = OneSessionEach::default();
    let d = Daemons::one(&h);
    let ask_the_hook = || d.world(0).world.processes.run(Command::new(HELPER, "/work/mac"));

    steps::commands_hold(&d, 0);
    let mut held = ask_the_hook();
    assert!((&mut held).now_or_never().is_none(), "the hook answered while commands hold");
    steps::commands_run(&d, 0);

    assert!(held.now_or_never().is_some_and(|answer| answer.succeeded()), "the held command runs");
    assert!(ask_the_hook().now_or_never().is_some_and(|answer| answer.succeeded()), "and every later one runs at once");
}

#[test]
#[should_panic(expected = "this scenario has 1 daemon(s), not 2")]
fn a_one_daemon_scenario_has_no_second_client() {
    let h = OneSessionEach::default();
    let d = Daemons::one(&h);

    d.client(1);
}

static PROBED: AtomicUsize = AtomicUsize::new(0);

fn probe<'d>(d: &'d mut Daemons<'_>) -> BoxFuture<'d, ()> {
    async move {
        let launched = d.program(1).launches().len();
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

/// Needs modules no map has, so nothing ever arms it.
const UNWIRED: Scenario = Scenario { name: "unwired", groups: &[], needs: &[ModuleId("X1"), ModuleId("X2")], run: probe };

/// Run on its own by the test below, which reads what it says.
#[test]
fn unwired() {
    check(&UNWIRED, Daemons::one);
}

#[test]
fn an_unarmed_scenario_says_what_it_waits_on_past_the_test_capture() {
    // The line is written past the capture, so only a run of this test binary shows it.
    let run = std::process::Command::new(std::env::current_exe().unwrap()).args(["--exact", "unwired"]).output().unwrap();

    assert!(run.status.success(), "{run:?}");
    assert!(String::from_utf8_lossy(&run.stderr).contains("unwired waits on X1, X2"), "{run:?}");
}

#[test]
#[should_panic(expected = "the lane's steps ran")]
fn a_real_process_lane_whose_modules_are_all_wired_runs_its_steps() {
    check_lane("handover_now", &[], || panic!("the lane's steps ran"));
}
