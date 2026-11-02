//! The Rust daemon's finish line: one named scenario per known-issues group that spans modules,
//! driving the daemon only through the wire and the fakes' scripts. A scenario is armed once R2
//! wires every module it needs (`harness::WIRED`); until then its test passes and says what it
//! waits on, so none is ever ignored.

pub mod harness;
pub mod lane;
pub mod scenarios;
pub mod steps;

use std::fmt;
use std::io::Write;
use std::path::Path;
use std::sync::{Arc, Mutex};

use futures::future::BoxFuture;
use tempfile::TempDir;
use tend_client::Client;
use tend_link::FakePipe;
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_terminal::FakeTerminal;
use tend_world::{FakeWorld, Install, MachineId, ManualClock, SeededRandom, SeqIds, World};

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
    pub run: for<'d, 'h> fn(&'d mut Daemons<'h>) -> BoxFuture<'d, ()>,
}

/// The fakes one daemon is composed on. Daemons composed together share the pipe and the
/// repository, as the machines of one person share their links and their remotes.
pub struct Fakes {
    pub machine: MachineId,
    pub program: Arc<FakeProgram>,
    pub pipe: FakePipe,
    pub repo: FakeRepo,
    pub terminal: FakeTerminal,
    /// The machines this daemon links to over the pipe: from Home (the first machine), every other
    /// machine of the scenario; from any other, none.
    pub reaches: Vec<MachineId>,
}

/// A daemon the harness composed: whatever keeps it running, and the credential its daemon hands the
/// person's app. Dropping it stops that daemon.
pub struct DaemonHandle {
    pub running: Box<dyn std::any::Any + Send>,
    pub app: String,
}

/// R2's compose, for scenarios. `src/harness.rs` is the one implementation.
pub trait Harness: Sync {
    fn compose(&self, w: World, install: Install, fakes: Fakes) -> BoxFuture<'_, DaemonHandle>;
}

/// Every daemon fakes stand in for, in a scenario on one machine (the Mac) or two (the Mac and the
/// devbox).
pub const MACHINES: [&str; 2] = ["mac", "devbox"];

/// The program every session runs: Claude Code's capabilities, scripted.
pub const PROGRAM: &str = "claude-code";
const CAN: Capabilities =
    Capabilities { steer: true, queue: true, follow_up: false, own_approval_asks: false, blocking_hook: true, tools_list_changed: true, fork: false };

/// One machine's processes and files, its install, its program and its terminal.
struct Machine {
    id: MachineId,
    world: FakeWorld,
    install: Install,
    program: Arc<FakeProgram>,
    terminal: FakeTerminal,
    reaches: Vec<MachineId>,
}

fn machine_id(name: &str) -> MachineId {
    MachineId::parse(name).unwrap_or_else(|error| panic!("{name}: {error}"))
}

impl Machine {
    fn new(name: &str, reaches: Vec<MachineId>, sockets: &Path, clock: &ManualClock, ids: &Arc<SeqIds>, random: &Arc<SeededRandom>) -> Machine {
        let own = FakeWorld::new();
        let world = World { clock: Arc::new(clock.clone()), timers: Arc::new(clock.clone()), ids: ids.clone(), random: random.clone(), ..own.world };
        let world = FakeWorld { world, clock: clock.clone(), ids: ids.clone(), random: random.clone(), ..own };
        let id = machine_id(name);
        let folder = sockets.join(name);
        std::fs::create_dir_all(&folder).unwrap_or_else(|error| panic!("{}: {error}", folder.display()));
        let program = Arc::new(FakeProgram::new(PROGRAM.parse().unwrap_or_else(|error| panic!("{PROGRAM}: {error}")), CAN, world.world.clone()));
        Machine { id, world, install: Install::under(&folder), program, terminal: FakeTerminal::default(), reaches }
    }

    /// A daemon composed on this machine and its install, with the pipe and the repository every
    /// machine of the scenario shares.
    fn compose<'h>(&self, h: &'h dyn Harness, pipe: &FakePipe, repo: &FakeRepo) -> BoxFuture<'h, DaemonHandle> {
        let fakes = Fakes {
            machine: self.id.clone(),
            program: self.program.clone(),
            pipe: pipe.clone(),
            repo: repo.clone(),
            terminal: self.terminal.clone(),
            reaches: self.reaches.clone(),
        };
        h.compose(self.world.world.clone(), self.install.clone(), fakes)
    }
}

/// A machine and the daemon running on it.
struct Daemon {
    on: Machine,
    running: Mutex<DaemonHandle>,
}

/// The daemons of one scenario, on one clock, one id source and one random source, each on its own
/// machine's processes and files, with its install's socket in a temp folder. It keeps the harness
/// that composed them, which composes a newcomer for a handover.
pub struct Daemons<'h> {
    harness: &'h dyn Harness,
    daemons: Vec<Daemon>,
    pipe: FakePipe,
    repo: FakeRepo,
    clock: ManualClock,
    _sockets: TempDir,
}

impl Daemons<'_> {
    /// Composes one daemon; outside an async context, with the runtime its daemon needs entered.
    pub fn one(h: &dyn Harness) -> Daemons<'_> {
        Daemons::on(h, &MACHINES[..1])
    }

    /// Composes the Mac's daemon and the devbox's.
    pub fn two(h: &dyn Harness) -> Daemons<'_> {
        Daemons::on(h, &MACHINES)
    }

    fn on<'h>(h: &'h dyn Harness, machines: &[&str]) -> Daemons<'h> {
        // Named without a dot, so no install path has a dot-folder segment D15's worktree root refuses.
        let sockets = tempfile::Builder::new().prefix("tend-").tempdir().unwrap_or_else(|error| panic!("a folder for the daemons' sockets: {error}"));
        let clock = ManualClock::starting_at(FakeWorld::START);
        let ids = Arc::new(SeqIds::default());
        let random = Arc::new(SeededRandom::new(0));
        let (pipe, repo) = (FakePipe::default(), FakeRepo::default());
        let reaches = |at: usize| if at == 0 { machines[1..].iter().map(|name| machine_id(name)).collect() } else { Vec::new() };
        // Last first, so every other daemon serves before Home links to it, as the devbox's daemon
        // runs before the Mac dials it.
        let mut daemons: Vec<Daemon> = machines
            .iter()
            .enumerate()
            .rev()
            .map(|(at, name)| {
                let on = Machine::new(name, reaches(at), sockets.path(), &clock, &ids, &random);
                let running = futures::executor::block_on(on.compose(h, &pipe, &repo));
                Daemon { on, running: Mutex::new(running) }
            })
            .collect();
        daemons.reverse();
        Daemons { harness: h, daemons, pipe, repo, clock, _sockets: sockets }
    }

    fn daemon(&self, at: usize) -> &Daemon {
        self.daemons.get(at).unwrap_or_else(|| panic!("this scenario has {} daemon(s), not {}", self.daemons.len(), at + 1))
    }

    /// The person's client for daemon `at`, as the app on that machine holds it: with the
    /// credential that daemon hands the app.
    pub fn client(&self, at: usize) -> Client {
        let daemon = self.daemon(at);
        let app = daemon.running.lock().unwrap_or_else(std::sync::PoisonError::into_inner).app.clone();
        Client::for_app(daemon.on.install.socket.clone(), &app).unwrap_or_else(|error| panic!("daemon {at}'s app credential: {error}"))
    }

    /// Daemon `at`'s fake program: every session that daemon launches runs on it, and the next prompt
    /// any of them takes plays what a scenario scripts.
    pub fn program(&self, at: usize) -> &FakeProgram {
        &self.daemon(at).on.program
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
        &self.daemon(at).on.id
    }

    /// Daemon `at`'s processes and files.
    pub fn world(&self, at: usize) -> &FakeWorld {
        &self.daemon(at).on.world
    }
}

/// The modules `needs` names that `wired` does not: what an unarmed scenario waits on.
pub fn waits_on(needs: &[ModuleId], wired: &[ModuleId]) -> Vec<ModuleId> {
    needs.iter().filter(|module| !wired.contains(module)).copied().collect()
}

/// Runs `scenario` on what `daemons` composes once R2 wires every module it needs. Until then it
/// says what the scenario waits on, past the test harness's capture, and passes.
pub fn check(scenario: &Scenario, daemons: fn(&dyn Harness) -> Daemons<'_>) {
    arm(scenario, daemons, harness::harness().as_deref(), harness::WIRED);
}

/// `check` with the harness and the wired modules given instead of read from `harness`.
pub fn arm(scenario: &Scenario, daemons: fn(&dyn Harness) -> Daemons<'_>, h: Option<&dyn Harness>, wired: &[ModuleId]) {
    let waits = waits_on(scenario.needs, wired);
    match (h, waits.is_empty()) {
        (Some(h), true) => run(scenario, h, daemons),
        (None, true) => panic!("{} is armed, but no harness composes R2", scenario.name),
        (_, false) => say(scenario.name, &waits),
    }
}

/// A lane that runs real binaries instead of composed daemons: armed like a scenario, it runs
/// `steps` once R2 wires every module it needs, and until then says what it waits on.
pub fn check_lane(name: &str, needs: &[ModuleId], steps: fn()) {
    let waits = waits_on(needs, harness::WIRED);
    if waits.is_empty() {
        steps();
    } else {
        say(name, &waits);
    }
}

fn say(name: &str, waits: &[ModuleId]) {
    let modules: Vec<String> = waits.iter().map(ModuleId::to_string).collect();
    let _ = writeln!(std::io::stderr(), "{name} waits on {}", modules.join(", "));
}

fn run(scenario: &Scenario, h: &dyn Harness, daemons: fn(&dyn Harness) -> Daemons<'_>) {
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_io().build().unwrap_or_else(|error| panic!("a runtime for {}: {error}", scenario.name));
    let _entered = runtime.enter();
    let mut composed = daemons(h);
    runtime.block_on((scenario.run)(&mut composed));
}
