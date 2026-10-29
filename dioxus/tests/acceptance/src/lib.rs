//! The Rust daemon's finish line: one named scenario per known-issues group that spans modules,
//! driving the daemon only through the wire and the fakes' scripts. A scenario is armed once R2
//! wires every module it needs (`harness::WIRED`); until then its test passes and says what it
//! waits on, so none is ever ignored.

pub mod harness;
pub mod scenarios;
pub mod steps;

use std::fmt;
use std::io::Write;
use std::path::Path;
use std::sync::Arc;

use futures::future::BoxFuture;
use tempfile::TempDir;
use tend_client::Client;
use tend_link::FakePipe;
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_terminal::FakeTerminal;
use tend_wire::next::SessionId;
use tend_world::{FakeWorld, Install, MachineId, ManualClock, SeqIds, World};

/// A known-issues group by its heading: `"1"` to `"33"`, or `"A"` to `"F"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct KiGroup(pub &'static str);

/// A module by its id on the module map (`"D5"`), or a composition root (`"R2"`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ModuleId(pub &'static str);

impl fmt::Display for ModuleId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.0)
    }
}

pub struct Scenario {
    pub name: &'static str,
    pub groups: &'static [KiGroup],
    pub needs: &'static [ModuleId],
    pub run: fn(&mut Daemons) -> BoxFuture<'_, ()>,
}

/// The fakes one daemon is composed on. Daemons composed together share the pipe and the
/// repository, as the machines of one person share their links and their remotes.
pub struct Fakes {
    pub machine: MachineId,
    pub program: Arc<FakeProgram>,
    pub pipe: FakePipe,
    pub repo: FakeRepo,
    pub terminal: FakeTerminal,
}

/// A daemon the harness composed: whatever keeps it running. Dropping it stops that daemon.
pub struct DaemonHandle(pub Box<dyn std::any::Any + Send>);

/// R2's compose, for scenarios. `src/harness.rs` is the one implementation.
pub trait Harness {
    fn compose(&self, w: World, install: Install, fakes: Fakes) -> BoxFuture<'_, DaemonHandle>;
}

/// Every daemon fakes stand in for, in a scenario on one machine (the Mac) or two (the Mac and the
/// devbox).
pub const MACHINES: [&str; 2] = ["mac", "devbox"];

/// The program every session runs: Claude Code's capabilities, scripted.
pub const PROGRAM: &str = "claude-code";
const CAN: Capabilities = Capabilities { steer: true, queue: true, follow_up: false, own_approval_asks: false, blocking_hook: true, tools_list_changed: true };

struct Daemon {
    world: FakeWorld,
    install: Install,
    machine: MachineId,
    program: Arc<FakeProgram>,
    _running: std::sync::Mutex<DaemonHandle>,
}

/// The daemons of one scenario, on one clock and one id source, each on its own machine's
/// processes and files, with its install's socket in a temp folder.
pub struct Daemons {
    daemons: Vec<Daemon>,
    pipe: FakePipe,
    repo: FakeRepo,
    clock: ManualClock,
    _sockets: TempDir,
}

impl Daemons {
    /// Composes one daemon; outside an async context, with the runtime its daemon needs entered.
    pub fn one(h: &dyn Harness) -> Self {
        Daemons::on(h, &MACHINES[..1])
    }

    /// Composes the Mac's daemon and the devbox's.
    pub fn two(h: &dyn Harness) -> Self {
        Daemons::on(h, &MACHINES)
    }

    fn on(h: &dyn Harness, machines: &[&str]) -> Self {
        let sockets = tempfile::tempdir().unwrap_or_else(|error| panic!("a folder for the daemons' sockets: {error}"));
        let clock = ManualClock::starting_at(FakeWorld::START);
        let ids = Arc::new(SeqIds::default());
        let (pipe, repo) = (FakePipe::default(), FakeRepo::default());
        let daemons = machines.iter().map(|name| Daemon::compose(h, name, sockets.path(), &clock, &ids, &pipe, &repo)).collect();
        Daemons { daemons, pipe, repo, clock, _sockets: sockets }
    }

    fn daemon(&self, at: usize) -> &Daemon {
        self.daemons.get(at).unwrap_or_else(|| panic!("this scenario has {} daemon(s), not {}", self.daemons.len(), at + 1))
    }

    /// The person's client for daemon `at`, as the app on that machine holds it.
    pub fn client(&self, at: usize) -> Client {
        Client::new(self.daemon(at).install.socket.clone())
    }

    /// The fake program session `s` runs: the one of the daemon whose launch handed the helper `s`.
    /// Its next prompt, on that daemon, plays what a scenario scripts.
    pub fn program(&self, s: &SessionId) -> &FakeProgram {
        let launched = |daemon: &&Daemon| daemon.program.launches().iter().any(|plan| plan.mcp.args.iter().any(|arg| arg == s.as_str()));
        self.daemons.iter().find(launched).map(|daemon| &*daemon.program).unwrap_or_else(|| panic!("no daemon has launched {s}"))
    }

    pub fn pipe(&self) -> &FakePipe {
        &self.pipe
    }

    pub fn repo(&self) -> &FakeRepo {
        &self.repo
    }

    pub fn clock(&self) -> &ManualClock {
        &self.clock
    }

    /// Daemon `at`'s machine, as the pipe names it.
    pub fn machine(&self, at: usize) -> &MachineId {
        &self.daemon(at).machine
    }

    /// Daemon `at`'s processes and files.
    pub fn world(&self, at: usize) -> &FakeWorld {
        &self.daemon(at).world
    }
}

impl Daemon {
    fn compose(h: &dyn Harness, name: &str, sockets: &Path, clock: &ManualClock, ids: &Arc<SeqIds>, pipe: &FakePipe, repo: &FakeRepo) -> Daemon {
        let own = FakeWorld::new();
        let world = World { clock: Arc::new(clock.clone()), timers: Arc::new(clock.clone()), ids: ids.clone(), ..own.world };
        let world = FakeWorld { world, clock: clock.clone(), ids: ids.clone(), ..own };
        let machine = MachineId::parse(name).unwrap_or_else(|error| panic!("{name}: {error}"));
        let folder = sockets.join(name);
        std::fs::create_dir_all(&folder).unwrap_or_else(|error| panic!("{}: {error}", folder.display()));
        let install = Install::under(&folder);
        let program = Arc::new(FakeProgram::new(PROGRAM.parse().unwrap_or_else(|error| panic!("{PROGRAM}: {error}")), CAN, world.world.clone()));
        let fakes = Fakes { machine: machine.clone(), program: program.clone(), pipe: pipe.clone(), repo: repo.clone(), terminal: FakeTerminal::default() };
        let running = futures::executor::block_on(h.compose(world.world.clone(), install.clone(), fakes));
        Daemon { world, install, machine, program, _running: std::sync::Mutex::new(running) }
    }
}

/// The modules `needs` names that `wired` does not: what an unarmed scenario waits on.
pub fn waits_on(needs: &[ModuleId], wired: &[ModuleId]) -> Vec<ModuleId> {
    needs.iter().filter(|module| !wired.contains(module)).copied().collect()
}

/// Runs `scenario` on what `daemons` composes once R2 wires every module it needs. Until then it
/// says what the scenario waits on, past the test harness's capture, and passes.
pub fn check(scenario: &Scenario, daemons: fn(&dyn Harness) -> Daemons) {
    arm(scenario, daemons, harness::harness().as_deref(), harness::WIRED);
}

/// `check` with the harness and the wired modules given instead of read from `harness`.
pub fn arm(scenario: &Scenario, daemons: fn(&dyn Harness) -> Daemons, h: Option<&dyn Harness>, wired: &[ModuleId]) {
    let waits = waits_on(scenario.needs, wired);
    match (h, waits.is_empty()) {
        (Some(h), true) => run(scenario, h, daemons),
        (None, true) => panic!("{} is armed, but no harness composes R2", scenario.name),
        (_, false) => say(scenario.name, &waits),
    }
}

/// A lane that runs real binaries instead of composed daemons: armed like a scenario, and its steps
/// are written once R2's binary exists.
pub fn check_lane(name: &str, needs: &[ModuleId]) {
    let waits = waits_on(needs, harness::WIRED);
    assert!(!waits.is_empty(), "{name} is armed: write its steps against R2's binary (contract lane)");
    say(name, &waits);
}

fn say(name: &str, waits: &[ModuleId]) {
    let modules: Vec<String> = waits.iter().map(ModuleId::to_string).collect();
    let _ = writeln!(std::io::stderr(), "{name} waits on {}", modules.join(", "));
}

fn run(scenario: &Scenario, h: &dyn Harness, daemons: fn(&dyn Harness) -> Daemons) {
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_io().build().unwrap_or_else(|error| panic!("a runtime for {}: {error}", scenario.name));
    let _entered = runtime.enter();
    let mut composed = daemons(h);
    runtime.block_on((scenario.run)(&mut composed));
}
