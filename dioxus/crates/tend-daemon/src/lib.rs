//! R2, the daemon's composition root: the one place that lists programs, tools and scarves and
//! wires the modules on them. `compose` is what the binary runs and what C9's harness calls with
//! fakes; modules never wire each other.
//!
//! Wired so far: D32 boots the daemon in its written phases (hosting ready, the state writer and
//! the socket, the revive of every session from its record, then the release), D1 is the state
//! writer the daemon holds while it runs, D2 serves the wire and the MCP endpoint (each procedure
//! waits until the revive has served what was composed over the writer), D3 runs every tool call,
//! admitted by D19 and judged by D28 (which asks D3's checker), D4 is the scarf book D19 lists and
//! admits from, D5 holds each conversation, the helper (D8) is handed to every launch by absolute
//! path, D10's far end serves the links other machines open to this one, D16 keeps the `Links`
//! every reader of another machine gets and serves this machine's memory floor, D17 serves
//! `gateway.*` and `devices.*`, D23 runs the monitors a session adds, D24 keeps the code Tendies
//! the revive brings back, D26 takes every mail a tool or rule sends and the home mail other
//! machines forward, D7 groups each mail D26 refuses and serves those groups, knows the build's
//! commits and watches the executor, D27 keeps the asks a tool or rule raises, serves this
//! machine's open ones to the others and the person's open asks, answers (each held for its Undo)
//! and undos across every machine this one links to, D11 keeps every session's record (on D1's
//! writer, D6's routes and D15's worktrees) and is the roster and session lookup every reader gets
//! (D26's joined with each linked machine's sessions, on whose host the person's verbs then run),
//! with its starts, ends, moves, rests, revives and briefs, D20 resolves every hand-off's holder,
//! which R2 launches or mails, D33 runs a session's workflows in D30's isolate, each pass one of D3's
//! listed runs, which `runs.list` and `runs.cancel` serve, and `catalog` lists every compiled
//! toolset and scarf.

mod accounts;
mod asks;
mod catalog;
mod cuts;
mod declared;
mod disk;
mod far;
mod launch_path;
mod linking;
mod lookup;
mod own;
mod person;
mod reads;
mod runs;
pub mod scopes;
mod sessions;
mod standing;
pub use launch_path::on_login_path;
pub use linking::LINKED;
use linking::{Linking, linked};
pub mod tracer;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::Duration;

use futures::FutureExt;
use futures::StreamExt;
use futures::future::BoxFuture;
use futures::stream::BoxStream;
use serde_json::Value;
use tend_admission::Admission;
use tend_asks::Asks;
use tend_boards::captures::Captures;
use tend_boards::{Boards, Png, Viewer};
use tend_boot::{BootFault, BootParts, Booted, Health, Phases, Revival, boot};
use tend_comments::Comments;
use tend_diagnostics::{BuildInfo, Diagnostics, LogEntry, LogKind, ProcessCpu};
use tend_files::Desk;
use tend_gardens::{Gardens, Resolved};
use tend_gate::Gate;
use tend_handover::{HandoverFault, OldDaemon, SocketClaim, Standing, WriterClaim, take_over};
use tend_isolate::Isolate;
use tend_isolate::saved::{self as saved_code, Saved};
use tend_link::{FarEnds, LinkCredential, Links, Pipe};
use tend_machines::Machines;
use tend_mail::{Mail, Message};
use tend_models::sign_in::SignIns;
use tend_models::{Models, Setup};
use tend_monitors::Monitors;
use tend_phone::{DeviceId, Gateway};
use tend_programs::Program;
use tend_registry::{Clash, Registry};
use tend_repo::{Remote, Repo};
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::{
    Answer, Caller, Checker, Done, GatedCall, Hand, Judgment, McpTools, MonitorId, MonitorSpec, RegionId, Repeat, Roster, Scarf, SessionId, SessionLookup,
    SessionRef, SettingId, ToolId, ToolListing, Toolset, Verb, Verbs, Verdict,
};
use tend_serve::{BuildId, ServeFault, Server, Snapshot, Speakers, UpdateHolds};
use tend_sessions::Holding;
use tend_settings::{Declarations, Scope, Settings};
use tend_state::{OpenRefusal, Writer};
use tend_templates::Templates;
use tend_tendies::Tendies;
use tend_turns::Conversations;
use tend_wire::Procedure;
use tend_wire::r#gen::machines as machine_files;
use tend_wire::r#gen::types::{
    DevicesRevokeInput, Empty, FilesGiveInput, GatewayConfigureInput, GiveReceipt, LogGroupKind, LogSubject, LogsGroupsAnswer, LogsGroupsAnswerHostsItem,
    MemoryMachinesAnswer, MemoryMachinesAnswerHostsItem, PermissionsJudgeInput, ProgramJudgment, ProgramJudgmentVerdict, SessionsRevealInput, SpawnAnswer,
    StationsConfigureInput,
};
use tend_wire::r#gen::{accounts as account_wire, agents as agents_wire, devices, files, gateway, logs, memory, permissions, sessions as wire, stations};
use tend_wire::next::{
    self as next, Answered, AsksUndo, Condition, Fill, GardenId, HoldLine, Holdings, Refusal, RefusalKind, ScarfId, SessionsHoldings, TendyId, Waits, WorkState,
};
use tend_workflows::Workflows;
use tend_worktrees::{Root, Worktrees};
use tend_world::{CommitId, Files, Install, MachineId, World};
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::JoinHandle;

use crate::sessions::{Sessions, Switcher, empty_board, lock};

/// The agent that tends Home: the scarf it wears, and what it reads standing, as it speaks only once
/// spoken to.
#[derive(Clone)]
pub struct HomeTendy {
    pub scarf: ScarfId,
    pub brief: tend_sdk::Brief,
}

/// What a daemon is composed on besides its world and install: the binary hands the real ones
/// (and the tracer's stand-ins), C9's harness hands fakes.
pub struct Parts {
    pub build: BuildId,
    pub machine: MachineId,
    /// Every program a session may run, each launched on the route D11 resolves for the session.
    pub programs: Vec<Arc<dyn Program>>,
    /// The helper inside the app bundle, by absolute path: every launch's MCP server and hook.
    pub helper: PathBuf,
    /// Where every session sits; each wears the scarf of the station it is spawned on.
    /// shortcut: one garden for all, until a station names its garden.
    pub garden: GardenId,
    pub repo: Arc<dyn Repo>,
    pub toolsets: Vec<Toolset>,
    pub scarves: Vec<Scarf>,
    /// The scarf whose rules answer the gate's judge events; none while no scarf judges.
    pub judging: Option<ScarfId>,
    /// Home's standing roles, each held in its scarf.
    pub roles: BTreeMap<tend_sdk::RoleName, ScarfId>,
    /// The code Tendies that stand in `garden` from the first boot on.
    pub standing: Vec<ScarfId>,
    /// Who tends `garden`, when one stands there: an agent resting until the person's words reach it.
    pub home_tendy: Option<HomeTendy>,
    /// The person's other machines this daemon links to, each over its pipe: whose open asks it
    /// collects and answers.
    /// shortcut: fixed at compose, until D16 keeps the person's machines and links each as it is added.
    pub machines: Vec<(MachineId, Arc<dyn Pipe>)>,
    /// The pipe to each machine the person links in Home's `machines.linked`.
    pub reach: Reach,
    /// The memory shares this machine's sessions run in (R-448), whose `ScopedProcesses` the
    /// programs spawn through; none where sessions run without one, as in C9's harness.
    pub memory_shares: Option<Arc<scopes::Scopes>>,
    /// Takes every lane another machine's link opens to this one (P7's `ends`, or C7's
    /// `FakePipe::serve`). Run once the daemon holds the install and serves, so a daemon refused
    /// the install never takes the running one's lanes.
    pub far: TakeLanes,
}

/// What takes the lanes other machines open to this one.
pub type TakeLanes = Box<dyn FnOnce() -> std::io::Result<FarEnds> + Send>;

/// The pipe to the machine named, at the ssh host the person gave it, whose every lane carries this
/// daemon's link credential (P7's `SshConfig.credential`).
pub type Reach = Arc<dyn Fn(&MachineId, &str, &LinkCredential) -> Arc<dyn Pipe> + Send + Sync>;

#[derive(Debug, thiserror::Error)]
pub enum ComposeFault {
    #[error(transparent)]
    Serve(#[from] ServeFault),
    #[error("the daemon stopped serving: {0}")]
    Stopped(String),
    #[error("the rule table is refused: {}", .0.why)]
    Rules(Refusal),
    #[error("the declared settings are refused: {}", .0.why)]
    Settings(Refusal),
    #[error("the compiled tools and scarves clash: {0}")]
    Registry(#[from] Clash),
    #[error("the app's credential: {0}")]
    Credential(std::io::Error),
    #[error("the state document: {0}")]
    State(OpenRefusal),
    #[error("the lanes other machines open: {0}")]
    Lanes(std::io::Error),
    #[error("the models' record: {0}")]
    Models(std::io::Error),
    #[error("the worktree root: {0}")]
    Worktrees(String),
    #[error("the kept reports: {0}")]
    Diagnostics(std::io::Error),
    #[error("the build's commits: {0}")]
    Build(String),
    #[error(transparent)]
    Boot(BootFault),
}

impl From<BootFault> for ComposeFault {
    fn from(fault: BootFault) -> ComposeFault {
        match fault {
            BootFault::Writer(refusal) => ComposeFault::State(refusal),
            BootFault::Serve(fault) => ComposeFault::Serve(fault),
            other => ComposeFault::Boot(other),
        }
    }
}

/// Where the daemon on `install` keeps the credential the person's app sends: a file only the
/// person can read (`0600`), in a folder beside the socket only the person can open (`0700`). It is
/// minted fresh at each compose and removed when the daemon stops.
/// shortcut: any process of the person can still read it, until A6's connect hands the app its
/// credential when it starts the daemon and no file holds it.
pub fn app_credential(install: &Install) -> PathBuf {
    install.socket.with_file_name("credentials").join("app")
}

/// Where the daemon on `install` takes the lanes other machines' links open to it: a socket in a
/// folder only the person can open (`0700`), which the binary makes before it listens. The far
/// command (`tend-daemon link <lane>`) hands each lane's ssh connection over here.
pub fn link_socket(install: &Install) -> PathBuf {
    install.socket.with_file_name("link").join("lanes.sock")
}

/// This build's commits, as its build script read them from the checkout: the head first.
fn this_build() -> Result<BuildInfo, ComposeFault> {
    let commits = include_str!(concat!(env!("OUT_DIR"), "/commits")).lines().map(CommitId::parse).collect::<Result<Vec<_>, _>>();
    let mut commits = commits.map_err(|error| ComposeFault::Build(error.to_string()))?.into_iter();
    let head = commits.next().ok_or_else(|| ComposeFault::Build("the build names no commit".to_owned()))?;
    Ok(BuildInfo::new(head, commits))
}

/// A composed daemon, serving on its install's socket until it is stopped, dropped, or a newcomer
/// on its install takes over. Dropping it lets go of the state writer at once and stops serving;
/// stopping it through `run` also removes the app's credential, which a handover leaves to the
/// newcomer.
pub struct Daemon {
    running: Option<JoinHandle<Result<Ended, ComposeFault>>>,
    stop: Option<oneshot::Sender<()>>,
    files: Arc<dyn Files>,
    credential: PathBuf,
    /// The state document's one writer, which D11 keeps its records through: its lock is the
    /// daemon's while it runs.
    state: Arc<Writer>,
}

/// How a daemon stopped serving.
enum Ended {
    Stopped,
    HandedOver,
}

impl Daemon {
    /// Serves until the socket fails, `stop` resolves or a newcomer takes over; a stop removes the
    /// app's credential, a handover leaves it to the newcomer.
    ///
    /// # Errors
    /// The socket's fault, the serving task's end, or a credential that cannot be removed.
    pub async fn run(mut self, stop: impl Future<Output = ()>) -> Result<(), ComposeFault> {
        let Some(mut running) = self.running.take() else { return Ok(()) };
        let ended = tokio::select! {
            ended = &mut running => ended,
            () = stop => {
                self.signal_stop();
                running.await
            }
        };
        match ended.map_err(|error| ComposeFault::Stopped(error.to_string()))? {
            Ok(Ended::HandedOver) => Ok(()),
            Ok(Ended::Stopped) => self.files.remove(&self.credential).await.map_err(ComposeFault::Credential),
            Err(fault) => Err(fault),
        }
    }
}

impl Daemon {
    /// Tells the serving task to stop; it is gone already when nothing hears.
    fn signal_stop(&mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
    }
}

impl Drop for Daemon {
    fn drop(&mut self) {
        self.state.let_go();
        self.signal_stop();
    }
}

/// What a running daemon holds, until it stops serving.
struct Serving {
    serving: JoinHandle<Result<(), ServeFault>>,
    /// D10's far end: every lane another machine opened, let go of when this ends.
    far: JoinHandle<()>,
    /// D11 following every conversation's turns, and D7 watching the executor.
    tasks: Vec<JoinHandle<()>>,
    booted: Arc<Booting>,
    standing: Standing,
    state: Arc<Writer>,
}

impl Serving {
    /// Serves until the socket fails, `stop` comes or a newcomer asks to take over; then ends every
    /// task, lets go of the writer and, for a newcomer, says so, naming the work it cut off.
    async fn run(mut self, stop: oneshot::Receiver<()>) -> Result<Ended, ComposeFault> {
        let (ended, asked) = tokio::select! {
            served = &mut self.serving => (Err(match served {
                Ok(served) => served.err().map_or_else(|| ComposeFault::Stopped("the server ended".to_owned()), ComposeFault::from),
                Err(error) => ComposeFault::Stopped(error.to_string()),
            }), None),
            _ = stop => (Ok(Ended::Stopped), None),
            asked = self.standing.asked() => match asked {
                Ok(asked) => (Ok(Ended::HandedOver), Some(asked)),
                Err(error) => (Err(ComposeFault::Stopped(format!("the handover socket stopped: {error}"))), None),
            },
        };
        let cut_off = self.booted.working();
        self.serving.abort();
        self.far.abort();
        self.tasks.iter().for_each(JoinHandle::abort);
        let _ = (&mut self.serving).await;
        let _ = (&mut self.far).await;
        for task in &mut self.tasks {
            let _ = task.await;
        }
        self.state.let_go();
        drop(self.booted);
        if let Some(asked) = asked
            && let Err(error) = asked.released(&cut_off).await
        {
            tracing::warn!(%error, "the newcomer hung up before this daemon said it let go");
        }
        ended
    }
}

/// The monitors every agent Tendy holds, whatever its scarf picks (Brian, 2026-10-28: "I agree that
/// monitors and clones, should be there."). A code Tendy owns none.
const MONITORS: [&str; 3] = ["monitors.add", "monitors.list", "monitors.remove"];

/// Any agent may propose a saved Safety decision, which only the person's press saves (Brian,
/// 2026-11-05: "any agent"; R-460).
const PROPOSE: &str = "safety.propose";

/// Composes a daemon on `w` and `install` and starts serving on the install's socket: taking over
/// from the daemon that runs there (D34), else through D32's boot; it answers once every session is
/// back.
///
/// # Errors
/// Another daemon holds the install's state document or it cannot be read, the app's credential
/// cannot be written, or the socket cannot be bound.
pub async fn compose(w: World, install: Install, mut parts: Parts) -> Result<Daemon, ComposeFault> {
    let code = Arc::new(saved_code::Late::default());
    parts.toolsets.push(saved_code::toolset(code.clone()));
    let knitted = knit_in(&w, &install, &mut parts).await;
    for scarf in parts.scarves.iter_mut().filter(|scarf| !scarf.code_only) {
        scarf.tools.extend(saved_code::TOOLS);
        let every_agent: Vec<ToolId> = MONITORS
            .iter()
            .chain([&PROPOSE])
            .map(|tool| ToolId::from_static(tool))
            .chain(tool_knit::TOOLS)
            .filter(|tool| !scarf.tools.contains(tool))
            .collect();
        scarf.tools.extend(every_agent);
    }
    let book = Arc::new(Registry::new(parts.toolsets.clone(), parts.scarves.clone())?);
    let rules = RuleTable::new(parts.scarves.clone(), parts.judging.clone()).map_err(ComposeFault::Rules)?;
    let tend_reads = [
        SettingId::from_static(AGENTS),
        SettingId::from_static(LADDERS),
        SettingId::from_static(LINKED),
        tend_runtime::automations::SETTING,
        standing::APPEARANCE,
        tend_wire::next::NEW_SCARVES,
        tend_wire::next::NEW_SAFETY,
        tend_wire::next::NEW_TEMPLATE,
    ];
    let declared =
        Declarations::of(&parts.toolsets, &parts.scarves).map_err(ComposeFault::Settings)?.home_alone(&tend_reads).garden_alone(&[tend_wire::next::SAFETY]);
    let opened = opened(&w, &install, own_sign_ins(&parts), parts.programs.clone()).await?;
    let diagnostics = diagnostics(&w, &install, this_build()?).await?;
    let lanes = std::mem::replace(&mut parts.far, Box::new(|| Ok(Box::pin(futures::stream::empty()))));
    let (late, served) = watch::channel(None);
    let board = empty_board(&w);
    let (links_to, links) = watch::channel(BTreeMap::new());
    let machines = Arc::new(Machines::new(w.clone(), install.clone(), links_to));
    for (m, pipe) in std::mem::take(&mut parts.machines) {
        machines.add(m, pipe);
    }
    let served = Served { composed: served, board: board.subscribe(), machines: machines.clone(), build: parts.build.clone(), here: parts.machine.clone() };
    let linking = Linking::new(w.clone(), machines, links.clone(), parts.reach.clone(), parts.build.clone());
    let credential = app_credential(&install);
    // A newcomer keeps the credential the person's app holds, so the app reaches it after the swap.
    let kept = w.files.read(&credential).await.ok().map(|app| String::from_utf8_lossy(&app).into_owned());
    let app = kept.clone().unwrap_or_else(|| w.ids.mint().to_string());
    let prepared = Prepared { parts, knitted, book, rules, declared, opened, diagnostics: diagnostics.clone(), board, links, linking, code, app: app.clone() };
    let booting = Arc::new(Booting {
        w: w.clone(),
        install: install.clone(),
        prepared: Mutex::new(Some(prepared)),
        composing: Mutex::default(),
        late,
        tasks: Mutex::default(),
    });
    let writer = || WriterClaim::new(install.state_dir(), w.clone());
    // The socket is the machine's own, whatever files the daemon's world holds.
    let socket = |app: &str| SocketClaim::new(install.socket.clone(), server(app, &served), World::real().files);
    let taken = match &kept {
        Some(app) => match take_over(&OldDaemon::on(&install.socket), writer(), socket(app), &Booted::new(booting.clone())).await {
            Err(HandoverFault::NoOldDaemon { .. }) => None,
            taken => Some(taken?),
        },
        None => None,
    };
    let running = match taken {
        Some(taken) => taken,
        None => boot(BootParts { phases: booting.clone(), writer: writer(), socket: socket(&app) }).await?,
    };
    w.files.write_private(&credential, app.into()).await.map_err(ComposeFault::Credential)?;
    let composed = booting.late.borrow().clone().ok_or_else(|| ComposeFault::Stopped("the boot served nothing".to_owned()))?;
    let ends = lanes().map_err(ComposeFault::Lanes)?;
    // shortcut: the lanes are the home machine's, until D16 names the machine that starts this daemon.
    let home = MachineId::parse("home").map_err(|error| ComposeFault::Lanes(std::io::Error::other(error)))?;
    let forwarded = far::Forwarded {
        sessions: composed.sessions.clone(),
        here: composed.records.clone(),
        desk: composed.desk.clone(),
        models: composed.models.clone(),
        boards: composed.boards.clone(),
        mail: composed.mail.clone(),
        asks: composed.asks.clone(),
        tendies: composed.tendies.clone(),
        gardens: composed.gardens.clone(),
        settings: composed.settings.clone(),
        templates: composed.templates.clone(),
        verbs: composed.verbs.clone(),
        logs: composed.diagnostics.clone(),
        machine: composed.here.clone(),
        runtime: composed.tools.runtime.clone(),
        disk: composed.disk.clone(),
    };
    let far = tokio::spawn(tend_link::serve(ends, home, Arc::new(forwarded)));
    drop(composed);
    let tasks = std::mem::take(&mut *lock(&booting.tasks));
    let state = running.writer.clone();
    let serving = Serving { serving: running.serving, far, tasks, booted: booting, standing: running.standing, state: running.writer };
    let (stop, stopped) = oneshot::channel();
    Ok(Daemon { running: Some(tokio::spawn(serving.run(stopped))), stop: Some(stop), files: w.files.clone(), credential, state })
}

/// What the boot composes the daemon from, built before it takes the writer: whatever can refuse
/// the compose refuses it before anything is taken.
struct Prepared {
    parts: Parts,
    /// The scarves the person knitted, each for the garden that picks it alone.
    knitted: BTreeMap<GardenId, Vec<ScarfId>>,
    book: Arc<Registry>,
    rules: RuleTable,
    declared: Declarations,
    opened: Opened,
    diagnostics: Diagnostics,
    board: watch::Sender<Snapshot>,
    links: Links,
    linking: Linking,
    /// D30's saved code, which every agent's scarf picks, served once the state document is open.
    code: Arc<saved_code::Late>,
    /// The person's app credential, which a paired phone's requests carry.
    app: String,
}

/// What every procedure is served from, once the revive serves it.
struct Composed {
    /// The state document's one writer, for what R2 serves straight from it.
    state: Arc<Writer>,
    phones: Gateway,
    /// The phones' door, open while Composed lives and phone access is on.
    _phone_door: tend_phone::Listening,
    /// D23, which runs again once the sessions its monitors wake are back.
    monitors: Arc<Monitors>,
    sessions: Arc<Sessions>,
    records: Arc<tend_sessions::Sessions>,
    settings: Arc<Settings>,
    desk: Arc<Desk>,
    mail: Arc<Mail>,
    /// The roster D26 reads: the sessions here and those each linked machine hosts.
    joined: Arc<lookup::Joined>,
    verbs: Arc<ComposedVerbs>,
    asks: Arc<Asks>,
    links: Links,
    diagnostics: Diagnostics,
    tools: Arc<SessionTools>,
    here: MachineId,
    /// The one garden every session sits in.
    garden: GardenId,
    models: Arc<Models>,
    /// The account homes Tend added here, and their sign-ins (D6).
    accounts: Arc<SignIns>,
    book: Arc<Registry>,
    templates: Arc<Templates>,
    /// D20, or why the standing gardens could not be written.
    gardens: Result<Arc<Gardens>, Refusal>,
    tendies: Arc<Tendies>,
    boards: Arc<Boards>,
    /// The panes listening to draw the board each shows, which D21 draws a board's image through.
    captures: Arc<Captures>,
    /// D31: the person's comments on the pages sessions draw, each sent to its session through D26.
    comments: Arc<Comments>,
    gate: Arc<Gate>,
    /// D33's workflows, each run in D30's isolate as its own session.
    workflows: Arc<Workflows>,
    /// The workflows a session starts with a tool, which the verbs hold weakly.
    _started: Arc<runs::Started>,
    /// D30's saved code, which the person reads whole.
    saved: Arc<Saved>,
    /// How the machines Home names are linked.
    linking: Linking,
    /// Home's automations switch as written, which the runtime and the monitors read.
    automations: watch::Sender<bool>,
    /// What Tend's sessions and clones take of this machine's disk.
    disk: Arc<disk::Disk>,
}

impl Composed {
    /// What a write to a setting `owner` declares in Home moves: routing and fences reread, machines
    /// relink, automations follow.
    fn home_changed(&self, owner: &str, written: bool) -> Result<(), Refusal> {
        match owner {
            "models" | "fence" if written => standing::reread(&self.models, &self.settings, &self.garden, &self.book)?,
            "machines" => self.linking.link(&self.settings, &self.garden),
            "automations" => self.automate(),
            _ => {}
        }
        Ok(())
    }

    /// Hands Home's automations switch on as now written; once it is on, what the runtime held goes.
    fn automate(&self) {
        let on = automations_on(&self.settings, &self.garden);
        self.automations.send_replace(on);
        if on {
            let runtime = self.tools.runtime.clone();
            tokio::spawn(async move { runtime.let_go().await });
        }
    }
}

/// Whether Home's `automations.run` is written on.
fn automations_on(settings: &Settings, garden: &GardenId) -> bool {
    settings.read::<serde_json::Value>(garden, &tend_runtime::automations::SETTING).is_ok_and(|value| tend_runtime::automations::is_on(&value))
}

/// Writes Home's automations switch down as off when the person has not chosen it, so Settings
/// shows the choice and no code default stands in for it (Brian, 2026-11-02: off until the TS
/// daemon is retired, as it already acts on the same pull requests).
async fn write_automations_down(settings: &Settings, garden: &GardenId) {
    let id = tend_runtime::automations::SETTING;
    if settings.value(garden, &id).is_some_and(|value| value.chosen.is_none())
        && let Answer::Refused(refusal) = settings.write(Scope::Home, &id, &[], serde_json::json!("off")).await
    {
        tracing::warn!(why = refusal.why, "{id} was not written down as off");
    }
}

/// Each garden reads its settings looking upward from now on: its own, then the gardens above it,
/// a session's own garden reading as the one the session stands in.
fn look_upward(settings: &Settings, gardens: &Result<Arc<Gardens>, Refusal>) {
    if let Ok(gardens) = gardens {
        let gardens = gardens.clone();
        settings.look_upward(Arc::new(move |garden: &GardenId| gardens.kept_path(garden)));
    }
}

/// Names `path` as Home's `id` once `made` has put it there, when the person has chosen none. Once
/// chosen this never runs again; clearing the choice comes back to it. A path not made leaves `id`
/// unset, and `unset` says what that means.
async fn name_unless_chosen(settings: &Settings, garden: &GardenId, id: SettingId, path: &Path, made: impl Future<Output = std::io::Result<()>>, unset: &str) {
    if settings.value(garden, &id).is_none_or(|value| value.chosen.is_some()) {
        return;
    }
    if let Err(error) = made.await {
        tracing::warn!(%error, path = %path.display(), "{id} stays unset: {unset}");
    } else if let Answer::Refused(refusal) = settings.write(Scope::Home, &id, &[], serde_json::json!(path)).await {
        tracing::warn!(why = refusal.why, "{id} was not written down");
    }
}

/// Writes the starter rules into the install's data folder and names them as Home's rules file, so
/// the first agent has rules to work by. A file already there stays as it is, and a file the person
/// deletes after stays gone, and the gate refuses without it.
async fn write_rules_down(w: &World, install: &Install, settings: &Settings, garden: &GardenId) {
    let path = install.data_dir.join(tool_safety_rules::STARTER_AT);
    let made = async {
        match w.files.kind(&path).await? {
            tend_world::FileKind::Missing => w.files.write_atomic(&path, tool_safety_rules::STARTER.into()).await,
            _ => Ok(()),
        }
    };
    name_unless_chosen(settings, garden, tool_safety_rules::RULES_FILE, &path, made, "the gate refuses every call").await;
}

/// Makes Pantry a folder in the install's data folder and names it in Home's settings, so Pantry
/// stands on a fresh install.
async fn write_pantry_down(w: &World, install: &Install, settings: &Settings, garden: &GardenId) {
    let path = install.data_dir.join(tool_databases::ROOT_AT);
    name_unless_chosen(settings, garden, tool_databases::ROOT, &path, w.files.create_dir_all(&path), "Pantry says it has no folder").await;
}

/// The daemon's boot phases (D32's `Phases`): hosting is ready, the parts are composed over the
/// writer the boot took, served once the revive has stopped every session, and released.
struct Booting {
    w: World,
    install: Install,
    prepared: Mutex<Option<Prepared>>,
    composing: Mutex<Option<Arc<Composed>>>,
    late: watch::Sender<Option<Arc<Composed>>>,
    /// The tasks the daemon runs while it serves, which it ends when it stops.
    tasks: Mutex<Vec<JoinHandle<()>>>,
}

impl Booting {
    /// The sessions served here whose turns run now: the work a handover would cut off.
    fn working(&self) -> Vec<String> {
        self.late.borrow().as_ref().map(|composed| working(&composed.records)).unwrap_or_default()
    }
}

impl Phases for Booting {
    /// shortcut: hosting is always ready, until a machine the daemon hosts on can be found not to be.
    fn hosting_ready(&self) -> BoxFuture<'_, Health> {
        futures::future::ready(Health::Passing).boxed()
    }

    fn compose(&self, writer: Arc<Writer>) -> BoxFuture<'_, Revival> {
        let prepared = lock(&self.prepared).take();
        async move {
            // The boot composes once, so the parts are there.
            let Some(prepared) = prepared else { return std::future::pending().await };
            let (composed, revival, answered) = composed(&self.w, &self.install, prepared, writer).await;
            composed.linking.link(&composed.settings, &composed.garden);
            let (records, tendies, workflows) = (composed.records.clone(), composed.tendies.clone(), composed.workflows.clone());
            let (joined, mail) = (composed.joined.clone(), composed.mail.clone());
            let roster = records.watch();
            let (far, board) = (joined.board(), composed.sessions.clone());
            let mut tasks = lock(&self.tasks);
            tasks.push(tokio::spawn(show_far(far, board)));
            tasks.push(tokio::spawn(sweep(
                composed.records.clone(),
                composed.saved.clone(),
                composed.settings.clone(),
                composed.gardens.clone(),
                self.w.clone(),
            )));
            tasks.push(tokio::spawn(async move { records.follow().await }));
            tasks.push(tokio::spawn(async move { workflows.follow(roster).await }));
            tasks.push(tokio::spawn(async move { joined.follow().await }));
            tasks.push(tokio::spawn(async move { mail.courier().await }));
            tasks.push(tokio::spawn(answers_to(composed.tendies.clone(), answered)));
            tasks.push(tokio::spawn(async move { tendies.run().await }));
            let runtime = composed.tools.runtime.clone();
            tasks.push(tokio::spawn(async move { runtime.follow_endings().await }));
            drop(tasks);
            *lock(&self.composing) = Some(Arc::new(composed));
            revival
        }
        .boxed()
    }

    fn serve(&self) -> BoxFuture<'_, ()> {
        let composed = lock(&self.composing).take();
        self.late.send_replace(composed.clone());
        async move {
            if let Some(composed) = composed {
                composed.sessions.stand_home_tendy().await;
            }
        }
        .boxed()
    }

    fn release(&self) -> BoxFuture<'_, ()> {
        let composed = self.late.borrow().clone();
        async move {
            if let Some(composed) = composed {
                lock(&self.tasks).push(tokio::spawn(composed.diagnostics.clone().watch()));
                let monitors = composed.monitors.revive().await;
                if let Ok(gardens) = &composed.gardens {
                    catalog::tend_every(&composed.tendies, &composed.boards, gardens, &composed.here).await;
                }
                tracing::info!(monitors, "released");
                for ask in composed.asks.here() {
                    if let tend_sdk::Asker::Tendy(tendy) = &ask.from {
                        composed.tendies.waits_on(tendy, ask.id.clone(), ask.raised_at);
                    }
                }
                composed.asks.resume().await;
            }
        }
        .boxed()
    }
}

/// The sessions `records` holds whose turns run now.
fn working(records: &tend_sessions::Sessions) -> Vec<String> {
    let roster = records.watch().borrow().clone();
    roster
        .entries
        .iter()
        .filter(|entry| matches!(entry.state, WorkState::Working { .. } | WorkState::Stalled { .. }))
        .map(|entry| entry.id.to_string())
        .collect()
}

/// The Home settings D11's sweep reads: how many days an archive is kept, and how many days a live
/// session may rest before the sweep ends it.
pub const ARCHIVE_DAYS: &str = "sweep.archive-days";
pub const IDLE_DAYS: &str = "sweep.idle-days";
/// How often D11's sweep runs, after the one at boot.
const SWEEP_EVERY: Duration = Duration::from_hours(1);

/// What declares D11's windows as settings, so Settings shows Home's defaults and the person changes
/// them there.
pub(crate) fn sweeping() -> Result<Toolset, tend_wire::next::IdError> {
    let days = |id: &str, label: &str, default: u64| -> Result<tend_sdk::SettingDecl, tend_wire::next::IdError> {
        Ok(tend_sdk::SettingDecl { id: SettingId::parse(id)?, label: label.to_owned(), default: serde_json::json!(default), control: tend_sdk::Control::Json })
    };
    let settings = vec![
        days(ARCHIVE_DAYS, "Days an ended session's archive is kept", 7)?,
        days(IDLE_DAYS, "Days a session may rest before it is ended, its work kept", 3)?,
    ];
    Ok(Toolset { id: tend_sdk::ToolsetId::parse("sweep")?, tools: Vec::new(), settings, secrets: Vec::new() })
}

/// The sweep's windows as each of `gardens` reads them, and Home's; a garden whose choice does not
/// read as days sweeps on Home's.
fn sweep_windows(settings: &Settings, gardens: &[GardenId]) -> Result<tend_sessions::ArchiveWindows, Refusal> {
    let window = |garden: &GardenId| {
        let days = |id: &'static str| settings.read::<u64>(garden, &SettingId::from_static(id)).map(|days| Duration::from_secs(days.saturating_mul(86_400)));
        Ok::<_, Refusal>(tend_sessions::Window { archive: days(ARCHIVE_DAYS)?, idle: days(IDLE_DAYS)? })
    };
    let read = gardens.iter().filter_map(|garden| match window(garden) {
        Ok(own) => Some((garden.clone(), own)),
        Err(refusal) => {
            tracing::warn!(%garden, why = refusal.why, "a garden's sweep windows are not days; it sweeps on Home's");
            None
        }
    });
    Ok(tend_sessions::ArchiveWindows { gardens: read.collect(), home: window(&tend_gardens::HOME)? })
}

/// D11's sweep at boot and every `SWEEP_EVERY`, each garden on its own windows.
async fn sweep(records: Arc<tend_sessions::Sessions>, saved: Arc<Saved>, settings: Arc<Settings>, gardens: Result<Arc<Gardens>, Refusal>, w: World) {
    loop {
        let standing: Vec<GardenId> = gardens.iter().flat_map(|gardens| gardens.list()).map(|garden| garden.id).collect();
        match sweep_windows(&settings, &standing) {
            Ok(windows) => {
                let swept = records.sweep(w.clock.wall(), &windows).await;
                saved.forget(&swept.removed).await;
                if let Some(why) = swept.unread {
                    tracing::warn!(why, "the sweep freed no orphan worktree");
                }
            }
            Err(refusal) => tracing::warn!(why = refusal.why, "Home's sweep windows are not days; nothing was swept"),
        }
        w.timers.sleep_until(w.clock.now() + SWEEP_EVERY).await;
    }
}

/// Each linked machine's sessions, on the board here as their machines draw them.
async fn show_far(mut far: watch::Receiver<Vec<lookup::FarRow>>, board: Arc<Sessions>) {
    loop {
        board.show_far(far.borrow_and_update().clone());
        if far.changed().await.is_err() {
            return;
        }
    }
}

/// Each answer D27 hands a code Tendy, to D24, which wakes its rules.
async fn answers_to(tendies: Arc<Tendies>, mut answered: mpsc::UnboundedReceiver<(TendyId, Answered)>) {
    while let Some((tendy, answer)) = answered.recv().await {
        tendies.answered(&tendy, answer).await;
    }
}

/// Every module composed over the state writer, what the revive works over, and the answers D27
/// hands code Tendies.
async fn composed(w: &World, install: &Install, prepared: Prepared, writer: Arc<Writer>) -> (Composed, Revival, mpsc::UnboundedReceiver<(TendyId, Answered)>) {
    let Prepared { parts, knitted, book, rules, declared, opened, diagnostics, board, links, linking, code: late_code, app } = prepared;
    let settings = Arc::new(Settings::on(writer.clone(), declared));
    write_automations_down(&settings, &parts.garden).await;
    write_rules_down(w, install, &settings, &parts.garden).await;
    write_pantry_down(w, install, &settings, &parts.garden).await;
    let automations = watch::Sender::new(automations_on(&settings, &parts.garden));
    let opened_models = opened.models.clone();
    let homes = parts.programs.iter().filter_map(|program| program.home().map(|kind| (program.name(), kind))).collect();
    let accounts = Arc::new(SignIns::new(w.clone(), opened_models.clone(), install.data_dir.join("accounts"), homes));
    let (conversations, records, switcher) = records_on(w, install, opened, &parts, writer.clone(), &settings);
    let records = Arc::new(records);
    let disk = Arc::new(disk::Disk::of(w.clone(), install));
    linking.machines.floor_from(&writer.watch().borrow());
    if let Err(refusal) = standing::reread(&opened_models, &settings, &parts.garden, &book) {
        tracing::warn!(why = refusal.why, "Home's fences or agents' ladder did not reach D6");
    }
    let cut_off = working(&records).len();
    if cut_off > 0 {
        let words = format!("the last daemon stopped while {cut_off} session(s) worked; each is revived and told to continue");
        diagnostics.log(LogEntry { kind: LogKind::CutOff, reason: "boot", subject: "sessions".to_owned(), words });
    }
    let sessions = Sessions::new(w.clone(), install, &parts, conversations.clone(), records.clone(), board, linking.machines.clone(), settings.clone());
    switcher.serve(&sessions);
    let templates = Arc::new(Templates::new(writer.clone()));
    let captures = Arc::new(Captures::new(w.clock.clone(), w.timers.clone(), w.ids.clone()));
    let boards = boards_on(&writer, &records, &templates, &book, &captures);
    // shortcut: Home picks every compiled scarf, until the person picks Home's scarves.
    let home = parts.scarves.iter().map(|scarf| scarf.id.clone()).filter(|id| !knitted.values().flatten().any(|knit| knit == id)).collect();
    let gardens =
        Gardens::open_owning(writer.clone(), records.clone(), book.clone(), home, catalog::errands(), parts.roles.clone(), knitted).await.map(Arc::new);
    look_upward(&settings, &gardens);
    let desk = Arc::new(Desk::new(records.clone(), w.clone(), install.data_dir.join("given")));
    let roster = records.watch();
    let checker = Arc::new(RuntimeChecker::default());
    let cuts = Arc::new(cuts::CutsCode { turns: sessions.turn_events(), saved: OnceLock::new() });
    let setting = settings.clone();
    let safety = Arc::new(move |garden: &GardenId| catalog::safety_of(&setting, garden));
    let gate = Arc::new(Gate::new(checker.clone(), safety, roster.clone(), cuts.clone(), w.clone()));
    let admit = Admission::new(roster.clone(), book.clone());
    let joined = Arc::new(lookup::Joined::new(w.clone(), writer.clone(), records.clone(), links.clone()));
    let mail = Arc::new(Mail::new(joined.clone(), conversations.clone(), links.clone(), writer.clone(), w.clone()));
    let comments = Arc::new(Comments::new(writer.clone(), boards.clone(), mail.clone(), w.ids.clone()));
    let (tendies, answered) = mpsc::unbounded_channel();
    let asks = Arc::new(Asks::new(records.clone(), conversations.clone(), links.clone(), tendies, writer.clone(), w.clone()));
    let tools = Arc::new(LateTools::default());
    let monitors = Arc::new(Monitors::new(records.clone(), tools.clone(), mail.clone(), writer.clone(), automations.subscribe(), w.clone()));
    let code_tendies = Arc::new(OnceLock::new());
    let started_workflows = Arc::new(OnceLock::new());
    let served_by = Arc::new(OnceLock::new());
    let verbs = Arc::new(ComposedVerbs {
        judging: parts.judging.clone(),
        joined: joined.clone(),
        sessions: sessions.clone(),
        mail: mail.clone(),
        diagnostics: diagnostics.clone(),
        asks: asks.clone(),
        monitors: monitors.clone(),
        boards: boards.clone(),
        templates: templates.clone(),
        comments: comments.clone(),
        gardens: gardens.clone(),
        tendies: code_tendies.clone(),
        machines: linking.machines.clone(),
        here: parts.machine.clone(),
        links: links.clone(),
        desk: desk.clone(),
        board_images: board_images(install),
        workflows: started_workflows.clone(),
        runtime: served_by.clone(),
        w: w.clone(),
    });
    let as_port: Arc<dyn tend_sdk::Verbs> = verbs.clone();
    mail.hands_off_through(&as_port);
    let ports =
        Ports { admit: Arc::new(admit), judge: gate.clone(), sessions: records.clone(), repo: parts.repo, verbs: verbs.clone(), words: sessions.clone() };
    let runtime = Runtime::new(w.clone(), ToolTable::new(parts.toolsets), rules, ports, writer.clone());
    served_by.get_or_init(|| runtime.downgrade());
    let asked = runtime.checker();
    checker.0.get_or_init(|| Arc::downgrade(&asked));
    let chosen = settings.clone();
    runtime.read_settings(Arc::new(move |garden: &GardenId, id: &SettingId| chosen.value(garden, id)));
    if let Ok(gardens) = &gardens {
        let gardens = gardens.clone();
        runtime.keep_stores(Arc::new(move |garden: &GardenId, scarf: &ScarfId| gardens.stores_in(garden, scarf)));
    }
    runtime.automate(automations.subscribe());
    let isolate = Arc::new(Isolate::new(w.clone(), records.clone()));
    let saved = Arc::new(Saved::new(isolate.clone(), writer.clone()));
    late_code.serve(saved.clone());
    cuts.saved.get_or_init(|| Arc::downgrade(&saved));
    let wearing = runtime.clone();
    let wear: tend_workflows::Wear = Arc::new(move |caller: &Caller| wearing.wear(caller));
    let workflows = Arc::new(Workflows::new(isolate, writer.clone(), w.clone(), parts.build.to_string(), wear));
    let started = Arc::new(runs::Started::new(runtime.clone(), workflows.clone(), mail.clone(), automations.subscribe()));
    started_workflows.get_or_init(|| Arc::downgrade(&started));
    // shortcut: the door opens on the port alone, until D17's relay link reaches a phone away from home.
    let phones = Gateway::open(w.clone(), tend_phone::Daemon { socket: install.socket.clone(), app }, install.ports.gateway, writer.clone()).await;
    let phone_door = phones.listen(if install.ports.on_network { tend_phone::Reach::Network } else { tend_phone::Reach::ThisMachine });
    let code = Arc::new(Tendies::new(tend_tendies::Parts {
        world: w.clone(),
        writer: writer.clone(),
        runtime: runtime.clone(),
        book: book.clone(),
        roster: roster.clone(),
        machine: parts.machine.clone(),
        every: Duration::from_mins(1),
        standing: parts.standing,
        home: parts.garden.clone(),
    }));
    code_tendies.get_or_init(|| Arc::downgrade(&code));
    let served = Arc::new(SessionTools { runtime, _asked: asked, book: book.clone(), roster, sessions: sessions.clone() });
    let late: Arc<dyn McpTools> = served.clone();
    tools.0.get_or_init(|| Arc::downgrade(&late));
    let revival = Revival { world: w.clone(), sessions: records.clone(), conversations, relaunch: sessions.clone(), tendies: code.clone() };
    let composed = Composed {
        state: writer,
        phones,
        _phone_door: phone_door,
        monitors,
        sessions,
        records,
        settings,
        desk,
        mail,
        joined,
        verbs,
        asks,
        links,
        diagnostics,
        tools: served,
        here: parts.machine,
        garden: parts.garden,
        models: opened_models,
        accounts,
        book,
        templates,
        gardens,
        tendies: code,
        boards,
        captures,
        comments,
        gate,
        workflows,
        _started: started,
        saved,
        linking,
        automations,
        disk,
    };
    (composed, revival, answered)
}

/// What the procedures are served from: none until the revive serves the composed parts, and what
/// the server serves before it (this build, the board, this machine's memory).
#[derive(Clone)]
struct Served {
    composed: watch::Receiver<Option<Arc<Composed>>>,
    board: watch::Receiver<Snapshot>,
    machines: Arc<Machines>,
    build: BuildId,
    here: MachineId,
}

impl Served {
    fn now(&self) -> Option<Arc<Composed>> {
        self.composed.borrow().clone()
    }

    /// The composed parts, once they are served.
    async fn ready(mut self) -> Result<Arc<Composed>, Refusal> {
        let served = self.composed.wait_for(Option::is_some).await.map(|composed| composed.clone());
        served.ok().flatten().ok_or_else(|| Refusal { kind: RefusalKind::Unreachable, why: "the daemon stopped serving".to_owned() })
    }

    /// Serves `P` to the person's app from the composed parts, once they are served.
    fn handle<P, F, Fut>(&self, server: &mut Server, run: F)
    where
        P: Procedure + 'static,
        P::Input: Send,
        P::Output: Send,
        F: Fn(Arc<Composed>, P::Input) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<P::Output, Refusal>> + Send + 'static,
    {
        let (served, run) = (self.clone(), Arc::new(run));
        server.handle::<P>(move |input: P::Input| {
            let (served, run) = (served.clone(), run.clone());
            async move { run(served.ready().await?, input).await }
        });
    }

    /// Serves `P` to the person's app on the machine that hosts the session `id` names: over its
    /// link when a linked machine does, else `here`.
    fn handle_on_host<P, F, Fut>(&self, server: &mut Server, id: fn(&P::Input) -> String, here: F)
    where
        P: Procedure + 'static,
        P::Input: Send,
        P::Output: Send,
        F: Fn(Arc<Composed>, P::Input) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<P::Output, Refusal>> + Send + 'static,
    {
        let here = Arc::new(here);
        self.handle::<P, _, _>(server, move |c, input| {
            let here = here.clone();
            async move {
                let session = id(&input);
                lookup::on_host::<P, _>(&c.joined, &Hand::Person, &session, input, |input| here(c.clone(), input)).await
            }
        });
    }
}

impl Speakers for Served {
    fn speaker(&self, credential: &str) -> Option<SessionId> {
        self.now()?.sessions.speaker(credential)
    }
}

impl McpTools for Served {
    fn list(&self, caller: &SessionId) -> ToolListing {
        self.now().map(|composed| composed.tools.list(caller)).unwrap_or_default()
    }

    fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        let (caller, tool, served) = (caller.clone(), tool.clone(), self.clone());
        async move {
            match served.ready().await {
                Ok(composed) => composed.tools.call(&caller, &tool, input).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        }
        .boxed()
    }

    fn check(&self, caller: &SessionId, repeat: &Repeat, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        let (caller, repeat, tool, served) = (caller.clone(), repeat.clone(), tool.clone(), self.clone());
        async move {
            match served.ready().await {
                Ok(composed) => composed.tools.check(&caller, &repeat, &tool, input).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        }
        .boxed()
    }
}

/// The daemon's server: every procedure it serves, each from the composed parts once the revive
/// serves them, and the board and the MCP endpoint.
fn server(app: &str, served: &Served) -> Server {
    let mut server = Server::new(served.build.clone(), app.to_owned(), Arc::new(served.clone()));
    server.stream(served.board.clone());
    server.mcp(Arc::new(served.clone()));
    served.handle::<wire::Spawn, _, _>(&mut server, |c, input| async move { c.sessions.spawn(input).await });
    served.handle::<next::SessionsSpawnOn, _, _>(&mut server, |c, input| async move { spawn_on(&c, input).await });
    served.handle_on_host::<wire::Prompt, _, _>(
        &mut server,
        |input| input.id.clone(),
        |c, input| async move { asks::prompt(&c.sessions, &c.asks, input).await },
    );
    served.handle_on_host::<wire::Recall, _, _>(&mut server, |input| input.id.clone(), |c, input| async move { c.sessions.recall(input).await });
    served.handle_on_host::<wire::Transcript, _, _>(&mut server, |input| input.id.clone(), |c, input| async move { c.sessions.transcript(&input).await });
    served.handle::<machine_files::UploadBegin, _, _>(&mut server, |c, input| async move { reads::upload_begin(c.sessions.uploads(), &input) });
    served.handle::<machine_files::UploadAppend, _, _>(&mut server, |c, input| async move { reads::upload_append(c.sessions.uploads(), &input) });
    served.handle::<machine_files::UploadComplete, _, _>(&mut server, |c, input| async move { reads::upload_complete(c.sessions.uploads(), &input).await });
    served.handle::<machine_files::Discard, _, _>(&mut server, |c, input| async move { c.sessions.uploads().discard(&input.id).await.map(|()| Empty {}) });
    served.handle::<wire::Move, _, _>(&mut server, |c, input| async move {
        wears_what_its_garden_picks(&c, &input)?;
        let id = input.id.clone();
        lookup::on_host::<wire::Move, _>(&c.joined, &Hand::Person, &id, input, |input| c.sessions.move_to(input)).await
    });
    served.handle_on_host::<wire::Await, _, _>(
        &mut server,
        |input| input.session.as_ref().map(|session| session.id.clone()).unwrap_or_default(),
        |c, input| async move { c.sessions.awaited(input).await },
    );
    served.handle_on_host::<wire::Abort, _, _>(&mut server, |input| input.id.clone(), |c, input| async move { c.sessions.abort(input).await });
    served.handle_on_host::<wire::Delete, _, _>(&mut server, |input| input.id.clone(), |c, input| async move { c.sessions.delete(input).await });
    served.handle_on_host::<wire::Rest, _, _>(&mut server, |input| input.id.clone(), |c, input| async move { c.sessions.rest(input).await });
    served.handle_on_host::<wire::Revive, _, _>(&mut server, |input| input.id.clone(), |c, input| async move { c.sessions.revive(input).await });
    served.handle_on_host::<wire::Show, _, _>(&mut server, |input| input.id.clone(), |c, input| async move { shown(&c.records, &input.id) });
    served.handle_on_host::<SessionsHoldings, _, _>(
        &mut server,
        |input| input.session.to_string(),
        |c, input| async move { holdings(&c.records, &input.session) },
    );
    served.handle::<stations::Configure, _, _>(&mut server, |c, input| async move {
        let owner = input.name.clone();
        let configured = configure(&c.settings, input).await;
        c.home_changed(&owner, configured.is_ok())?;
        configured
    });
    served.handle::<agents_wire::Configure, _, _>(
        &mut server,
        |c, input| async move { declared::configure(&c.settings, &c.garden, c.here.as_str(), input).await },
    );
    served.handle::<next::SettingsWrite, _, _>(&mut server, |c, input| async move {
        if let Some((machine, link)) = far_garden(&c, &input.garden)? {
            return lookup::forward::<next::SettingsWrite>(&link, &Hand::Person, machine.as_str(), input).await;
        }
        let in_home = input.garden == tend_gardens::HOME;
        let at = if in_home { Scope::Home } else { Scope::Garden(input.garden.clone()) };
        gardens_of(&c)?.picks(&input.garden)?;
        catalog::alone(gardens_of(&c)?, &c.settings, &input.garden, &input.id, &input.value)?;
        if in_home {
            declared::apart(&c.settings, &c.garden, &input.id, &input.value)?;
        }
        let written = reads::done(c.settings.write(at, &input.id, &input.path, input.value).await);
        if in_home {
            c.home_changed(input.id.as_str().split('.').next().unwrap_or_default(), written.is_ok())?;
        }
        written
    });
    served.handle::<next::GardensSettings, _, _>(&mut server, |c, input| async move {
        if let Some((machine, link)) = far_garden(&c, &input.garden)? {
            return lookup::forward::<next::GardensSettings>(&link, &Hand::Person, machine.as_str(), input).await;
        }
        gardens_of(&c)?.picks(&input.garden)?;
        Ok(c.settings.own(&input.garden))
    });
    served.handle::<next::GardensPress, _, _>(&mut server, |c, input| async move {
        let picks = gardens_of(&c)?.picks(&input.garden).map_err(|_| Refusal {
            kind: RefusalKind::Denied,
            why: format!("{} is not on this machine: a press runs only on the machine it was made on", input.garden),
        })?;
        let shown = catalog::plan_of(&c.tools.runtime, &input.garden, &picks);
        Ok(reads::garden_press(&c.tools.runtime, shown.as_ref().map(|plan| &plan.view), input).await)
    });
    let given = served.clone();
    server.handle_as::<files::Give>(move |caller: SessionId, input: FilesGiveInput| {
        let given = given.clone();
        async move { give(&given.ready().await?.desk, &caller, Path::new(&input.path)).await }
    });
    served.handle::<next::ModelsShow, _, _>(&mut server, |c, _| async move { Ok(standing::models(&c.models, &reads::settings(&c.settings, &c.garden)).await) });
    let build = served.build.to_string();
    served.handle::<next::HealthShow, _, _>(&mut server, move |c, _| {
        let build = build.clone();
        async move { Ok(standing::health(build, reads::links(&c.links, &c.joined), c.diagnostics.groups())) }
    });
    served.handle::<next::HealthFootShow, _, _>(&mut server, |c, _| async move {
        let settings = reads::settings(&c.settings, &c.garden);
        Ok(standing::foot(&c.models, reads::links(&c.links, &c.joined), c.phones.status().devices, &settings))
    });
    served.handle::<next::AutomationsHeld, _, _>(&mut server, |c, _| async move { Ok(c.tools.runtime.held()) });
    served.handle::<logs::Groups, _, _>(&mut server, |c, _| async move { Ok(log_groups(&c.here, c.diagnostics.groups())) });
    served.handle::<wire::OpenAsks, _, _>(&mut server, |c, _| async move { Ok(asks::open(&c.here, c.asks.open().await, c.records.as_ref())) });
    served.handle::<wire::AnswerAsk, _, _>(&mut server, |c, input| async move { asks::answer(&c.asks, &c.links, input, Hand::Person).await });
    served.handle::<AsksUndo, _, _>(&mut server, |c, input| async move { asks::undo(&c.asks, &c.links, input, Hand::Person).await });
    served.handle::<next::AsksList, _, _>(&mut server, |c, _| async move { Ok(c.asks.here()) });
    served.handle::<next::AsksAnswer, _, _>(&mut server, |c, input| async move { reads::answer(&c.asks, &c.links, input).await });
    served.handle::<next::SettingsList, _, _>(&mut server, |c, _| async move { Ok(reads::settings(&c.settings, &c.garden)) });
    served.handle::<next::MachinesLinks, _, _>(&mut server, |c, _| async move { Ok(reads::links(&c.links, &c.joined)) });
    served.handle::<next::MachinesPress, _, _>(&mut server, |c, input| async move { Ok(c.linking.press(input).await) });
    served.handle::<next::SessionsStorage, _, _>(&mut server, |c, _| async move { Ok(reads::storage(&c.records, &c.disk, &c.links).await) });
    served.handle::<account_wire::List, _, _>(&mut server, |c, _| async move { accounts::list(&c.here, &c.accounts, &c.models).await });
    served.handle::<account_wire::Add, _, _>(&mut server, |c, input| async move {
        accounts::add(&c.accounts, &c.models, accounts::account(&c.here, &input.machine, &input.program, &input.name)?).await
    });
    served.handle::<account_wire::Remove, _, _>(&mut server, |c, input| async move {
        accounts::remove(&c.accounts, &accounts::account(&c.here, &input.machine, &input.program, &input.name)?).await.map(|()| Empty {})
    });
    served.handle::<account_wire::Schedule, _, _>(&mut server, |c, input| async move {
        accounts::schedule(&c.models, &accounts::account(&c.here, &input.machine, &input.program, &input.name)?, &input.availability).await
    });
    served.handle::<account_wire::SignInBegin, _, _>(&mut server, |c, input| async move {
        c.accounts.begin(&accounts::account(&c.here, &input.machine, &input.program, &input.name)?).await.map(accounts::started)
    });
    served.handle::<account_wire::SignInComplete, _, _>(&mut server, |c, input| async move {
        c.accounts.complete(&input.key, &input.code).await.map(accounts::status)
    });
    served.handle::<account_wire::SignInStatus, _, _>(&mut server, |c, input| async move { c.accounts.status(&input.key).map(accounts::status) });
    served.handle_on_host::<next::SessionsState, _, _>(
        &mut server,
        |input| input.session.to_string(),
        |c, input| async move {
            match c.sessions.waits_for_memory(&input.session) {
                true => Ok(WorkState::Waits { for_step: "memory".to_owned() }),
                false => reads::state(&c.records, &input.session),
            }
        },
    );
    served.handle_on_host::<next::SessionsLanded, _, _>(
        &mut server,
        |input| input.session.to_string(),
        |c, input| async move { reads::landed(&c.records, &c.models, &input.session) },
    );
    served.handle::<next::TemplatesList, _, _>(&mut server, |c, _| async move { Ok(c.templates.list()) });
    served.handle::<next::TemplatesWrite, _, _>(&mut server, |c, input| async move { reads::done(c.templates.write(input.template, Hand::Person).await) });
    served.handle::<next::GardensStart, _, _>(&mut server, |c, input| async move {
        catalog::start_garden(gardens_of(&c)?, &c.tendies, &c.here, &c.settings, &c.templates, input).await
    });
    served.handle::<next::GardensList, _, _>(&mut server, |c, _| async move {
        let here = catalog::listed(&c.tools.runtime, &c.settings, &c.templates, gardens_of(&c)?.list());
        let here = here.into_iter().map(|garden| next::Garden { machine: c.here.to_string(), ..garden });
        let far = c.joined.far_gardens().into_iter().filter(|garden| gardens_of(&c).is_ok_and(|kept| kept.picks(&garden.id).is_err()));
        Ok(here.chain(far).collect())
    });
    served.handle::<next::GardensCreateOn, _, _>(&mut server, |c, input| async move {
        if input.machine == c.here.as_str() {
            return catalog::create(gardens_of(&c)?, &c.tendies, &c.here, input.new).await.map(|(done, _)| done);
        }
        let link = MachineId::parse(&input.machine).ok().and_then(|machine| c.links.borrow().get(&machine).cloned().map(|link| (machine, link)));
        let Some((machine, link)) = link else {
            return Err(Refusal { kind: RefusalKind::Unknown { closest: Vec::new() }, why: format!("this machine links to no machine {}", input.machine) });
        };
        let made = lookup::forward::<next::GardensCreate>(&link, &Hand::Person, machine.as_str(), input.new).await?;
        c.joined.read_gardens(&machine, &link).await;
        Ok(made)
    });
    served.handle::<next::GardensCreate, _, _>(&mut server, |c, input| async move {
        catalog::create(gardens_of(&c)?, &c.tendies, &c.here, input).await.map(|(done, _)| done)
    });
    served.handle::<next::GardensEnd, _, _>(&mut server, |c, input| async move {
        if let Some((machine, link)) = far_garden(&c, &input.garden)? {
            let ended = lookup::forward::<next::GardensEnd>(&link, &Hand::Person, machine.as_str(), input).await?;
            c.joined.read_gardens(&machine, &link).await;
            return Ok(ended);
        }
        end_garden(gardens_of(&c)?, &c.tendies, &c.boards, &c.settings, &c.templates, &c.tools.runtime, input).await
    });
    served.handle::<next::GardensKeepOpen, _, _>(&mut server, |c, input| async move {
        if let Some((machine, link)) = far_garden(&c, &input.garden)? {
            let kept = lookup::forward::<next::GardensKeepOpen>(&link, &Hand::Person, machine.as_str(), input).await?;
            c.joined.read_gardens(&machine, &link).await;
            return Ok(kept);
        }
        reads::done(gardens_of(&c)?.keep_open(&input.garden).await)
    });
    served.handle::<next::GardensSuggestions, _, _>(&mut server, |c, _| async move { Ok(gardens_of(&c)?.suggestions()) });
    served.handle::<next::GardensAccept, _, _>(&mut server, |c, input| async move {
        catalog::accept_suggestion(gardens_of(&c)?, &c.tendies, &c.here, &c.settings, &c.templates, &input.garden).await
    });
    served.handle::<next::GardensSafety, _, _>(&mut server, |c, input| async move {
        if let Some((machine, link)) = far_garden(&c, &input.garden)? {
            let switched = lookup::forward::<next::GardensSafety>(&link, &Hand::Person, machine.as_str(), input).await?;
            c.joined.read_gardens(&machine, &link).await;
            return Ok(switched);
        }
        catalog::switch_safety(gardens_of(&c)?, &c.settings, input).await
    });
    served.handle::<next::GardensDismiss, _, _>(&mut server, |c, input| async move { reads::done(gardens_of(&c)?.dismiss(&input.garden).await) });
    served.handle::<next::ScarvesList, _, _>(&mut server, |c, _| async move {
        Ok(reads::scarves(&c.book, &gardens_of(&c).map(|gardens| gardens.scarf_slots()).unwrap_or_default()))
    });
    served.handle::<next::TendiesList, _, _>(&mut server, |c, _| async move { Ok(reads::named_tendies(c.tendies.list())) });
    served.handle::<next::TendiesLog, _, _>(&mut server, |c, input| async move { Ok(reads::tendy_log(c.tendies.log(&input.tendy, tend_tendies::Cursor(0)))) });
    served.handle::<next::ScarvesWords, _, _>(&mut server, |c, input| async move { reads::scarf_words(&c.book, &input.scarf) });
    served.handle::<next::TendiesDrawn, _, _>(&mut server, |c, _| async move {
        Ok(c.tendies.list().into_iter().map(|tendy| (tendy.id.clone(), c.boards.tendy_fills(&tendy.id))).filter(|(_, fills)| !fills.is_empty()).collect())
    });
    served.handle::<next::HomeTendyOf, _, _>(&mut server, |c, _| async move { Ok(c.sessions.home_tendy()) });
    served.handle::<next::TendiesStart, _, _>(&mut server, |c, input| async move {
        lives_on(&c, &input.garden, &input.machine)?;
        if input.machine == c.here.as_str() || far_garden(&c, &input.garden)?.is_none() {
            gardens_of(&c)?.holds(&input.garden, &input.scarf)?;
        }
        Ok(runs::start_tendy(&c.tools.runtime, &c.tendies, &c.links, &c.here, input, Hand::Person).await)
    });
    served.handle::<next::RunsList, _, _>(&mut server, |c, _| async move { Ok(runs::list(&c.tools.runtime)) });
    served.handle::<next::RunsCancel, _, _>(&mut server, |c, input| async move { runs::cancel(&c.tools.runtime, input) });
    served.handle::<next::WorkflowsView, _, _>(&mut server, |c, input| async move { runs::view(&c.workflows, &input) });
    served.handle::<next::CodeHeld, _, _>(&mut server, |c, input| async move { Ok(c.saved.held(&input.session)) });
    let running = served.clone();
    server.handle_as::<next::WorkflowsRun>(move |caller: SessionId, input: next::WorkflowRun| {
        let running = running.clone();
        async move {
            let c = running.ready().await?;
            Ok(runs::run_workflow(&c.tools.runtime, &c.workflows, &caller, c.sessions.caller(&caller), input).await)
        }
    });
    served.handle::<next::TendiesPress, _, _>(&mut server, |c, input| async move { Ok(reads::tendy_press(&c.boards, &c.tendies, input).await) });
    served.handle::<next::TendiesStop, _, _>(&mut server, |c, input| async move { Ok(c.tendies.stop(&input.tendy).await) });
    served.handle_on_host::<next::BoardsDrawn, _, _>(&mut server, reads::agent_of, |c, input| async move { Ok(reads::drawn(&c.boards, &input.board)) });
    served.handle::<next::BoardsPresence, _, _>(&mut server, |c, input| async move {
        Ok(c.boards.presence(&input.board, c.verbs.w.clock.wall()).into_iter().map(|viewer| viewer.hand).collect())
    });
    served.handle::<next::BoardsLook, _, _>(&mut server, |c, input| async move {
        c.boards.look(&input.board, Viewer { hand: Hand::Person }, c.verbs.w.clock.wall());
        Ok(next::Done::new("looking", true))
    });
    served.handle::<next::BoardsCaptureListen, _, _>(&mut server, |c, input| async move { Ok(c.captures.listen(&input.board).await) });
    served.handle::<next::BoardsCaptureAnswer, _, _>(&mut server, |c, input| async move {
        use base64::Engine as _;
        let shot = match input.shot {
            next::Shot::Png(png) => Ok(Png(base64::engine::general_purpose::STANDARD
                .decode(png)
                .map_err(|error| Refusal { kind: RefusalKind::Invalid, why: format!("the capture is not base64: {error}") })?)),
            next::Shot::Refused(why) => Err(why),
        };
        c.captures.answer(&input.ask, shot).map_err(|why| Refusal { kind: RefusalKind::Gone, why })?;
        Ok(next::Done::new("captured", input.ask))
    });
    served.handle::<tend_wire::r#gen::reports::File, _, _>(&mut server, |c, input| async move {
        let tend_wire::r#gen::types::ReportsFileInput { title, tried, happened, expected, evidence } = input;
        let report = tend_diagnostics::Report { by: tend_diagnostics::Filer::Person, title, tried, happened, expected, evidence, calls: Vec::new() };
        reads::filed(&c.diagnostics, &c.here, report).await
    });
    served.handle::<next::ReportsKept, _, _>(&mut server, |c, _| async move { Ok(reads::reports(&c.diagnostics, &c.here, &c.links).await) });
    served.handle::<next::BoardsSaveFilter, _, _>(&mut server, |c, input| async move { reads::done(c.boards.save_filter(&input.board, input.filter).await) });
    served.handle::<next::BoardsFilter, _, _>(&mut server, |c, input| async move { Ok(c.boards.filter(&input.board)) });
    served.handle::<next::BoardsPages, _, _>(&mut server, |c, input| async move { Ok(reads::pages(&c.boards, &input.board)) });
    served.handle::<next::CommentsSend, _, _>(&mut server, |c, input| async move { reads::done(c.comments.deliver(Hand::Person, input.letter).await) });
    served.handle::<next::CommentsReply, _, _>(
        &mut server,
        |c, input| async move { reads::done(c.comments.reply(Hand::Person, &input.thread, input.body).await) },
    );
    served.handle::<next::CommentsResolve, _, _>(&mut server, |c, input| async move { reads::done(c.comments.resolve(Hand::Person, &input.thread).await) });
    served.handle::<next::CommentsThreads, _, _>(&mut server, |c, input| async move { Ok(c.comments.threads(&input.board)) });
    served.handle::<next::RefusalsList, _, _>(&mut server, |c, _| async move { Ok(reads::refusals(&c.gate)) });
    person::serve(&mut server, served);
    served.handle_on_host::<wire::FilesList, _, _>(
        &mut server,
        |input| input.id.clone(),
        |c, input| async move { reads::tree(&c.desk, &c.records, input).await },
    );
    served.handle_on_host::<wire::FilesRead, _, _>(
        &mut server,
        |input| input.id.clone(),
        |c, input| async move { reads::read(&c.desk, &c.records, input).await },
    );
    served.handle_on_host::<next::FilesWrite, _, _>(
        &mut server,
        |input| input.session.to_string(),
        |c, input| async move { reads::write(&c.desk, input).await },
    );
    let revealed = served.clone();
    server.handle_as::<wire::Reveal>(move |caller: SessionId, input: SessionsRevealInput| {
        let revealed = revealed.clone();
        async move { reads::reveal(&revealed.ready().await?.desk, &caller, input).await }
    });
    served.handle_on_host::<next::SessionsRevealed, _, _>(
        &mut server,
        |input| input.session.to_string(),
        |c, input| async move { Ok(reads::revealed(&c.desk, &input.session)) },
    );
    server.update_hold(RosterHolds(served.clone()));
    let judging = served.clone();
    server.handle_as::<permissions::Judge>(move |caller: SessionId, input: PermissionsJudgeInput| {
        let judging = judging.clone();
        async move {
            let c = judging.ready().await?;
            let call = c.sessions.own_call(&caller, &input.door, &input.tool, input.input, input.cwd.as_deref())?;
            Ok(judged(c.gate.judge(call).await))
        }
    });
    serve_phones(&mut server, served);
    let (here, machines) = (served.here.clone(), served.machines.clone());
    server.handle::<memory::Machines>(move |_| {
        let (here, machines) = (here.clone(), machines.clone());
        async move {
            let hosts = machines.memory().await.map(|memory| MemoryMachinesAnswerHostsItem { machine: here.to_string(), local: true, memory });
            Ok(MemoryMachinesAnswer { hosts: hosts.into_iter().collect(), unreachable: Vec::new() })
        }
    });
    served.handle::<next::MemoryConfigure, _, _>(&mut server, |c, input: next::MemoryFloor| async move {
        if input.machine != c.here.as_str() {
            // shortcut: another machine's floor is refused, until it is forwarded over that machine's link.
            return Err(unwired("a memory floor for another machine waits on forwarding it over its link"));
        }
        let kept = c.linking.machines.set_floor(&c.state, input.floor_bytes).await;
        kept.map_err(|fault| Refusal { kind: RefusalKind::Unreachable, why: fault.to_string() })?;
        Ok(Done::new("floor", input.machine))
    });
    server
}

/// Ends `input`'s garden here: its sessions, its code Tendies and what it chose.
pub(crate) async fn end_garden(
    gardens: &Gardens,
    tendies: &Tendies,
    boards: &Boards,
    settings: &Settings,
    templates: &Templates,
    runtime: &Runtime,
    input: next::GardenEnding,
) -> Result<Done, Refusal> {
    let why = tend_sessions::EndReason::Cancelled { by: Hand::Person, why: input.why };
    let ended = reads::done(gardens.end(&input.garden, why).await)?;
    for tendy in tendies.end_garden(&input.garden).await {
        boards.forget_tendy(&tendy).await;
    }
    catalog::forget_plan(runtime, &input.garden).await?;
    settings.forget(&input.garden).await?;
    templates.forget(&input.garden).await?;
    Ok(ended)
}

/// The machine `g` lives on and the link to it, when it lives on a linked machine. A garden kept here
/// is handled here, whatever a linked machine lists.
fn far_garden(c: &Composed, g: &next::GardenId) -> Result<Option<(MachineId, Arc<tend_link::Link>)>, Refusal> {
    if gardens_of(c)?.picks(g).is_ok() {
        return Ok(None);
    }
    c.joined.garden_host(g)
}

/// Refuses a start on `machine` in a garden that lives on another: everything in a garden runs where it
/// lives. Home and the Errands garden stand on every machine.
fn lives_on(c: &Composed, g: &next::GardenId, machine: &str) -> Result<(), Refusal> {
    if *g == next::HOME || *g == next::ERRANDS {
        return Ok(());
    }
    let lives = match far_garden(c, g)? {
        Some((host, _)) => host,
        None if gardens_of(c)?.picks(g).is_ok() => c.here.clone(),
        None => return Ok(()),
    };
    if lives.as_str() == machine {
        return Ok(());
    }
    Err(Refusal { kind: RefusalKind::Invalid, why: format!("{g} lives on {lives}: what it starts runs there, not on {machine}") })
}

/// D20, or why the standing gardens could not be written.
fn gardens_of(c: &Composed) -> Result<&Arc<Gardens>, Refusal> {
    c.gardens.as_ref().map_err(Clone::clone)
}

/// The update hold over D11's roster: how many sessions here work, at once and on each change,
/// until none does, then that it holds, and again whenever the count changes.
/// shortcut: a held daemon still starts turns, until D5 holds new turns while the app holds it.
struct RosterHolds(Served);

impl UpdateHolds for RosterHolds {
    fn hold(&self) -> BoxStream<'static, HoldLine> {
        let served = self.0.clone();
        let roster = futures::stream::once(async move { served.ready().await.ok().map(|composed| composed.records.watch()) });
        roster.filter_map(futures::future::ready).flat_map(|roster| futures::stream::unfold((roster, None), hold_line)).boxed()
    }
}

/// The next line of a hold on `roster`, once the count of working sessions differs from `said`.
async fn hold_line((mut roster, said): (watch::Receiver<Arc<Roster>>, Option<usize>)) -> Option<(HoldLine, (watch::Receiver<Arc<Roster>>, Option<usize>))> {
    loop {
        let working =
            roster.borrow_and_update().entries.iter().filter(|entry| matches!(entry.state, WorkState::Working { .. } | WorkState::Stalled { .. })).count();
        if said != Some(working) {
            let line = match u32::try_from(working).unwrap_or(u32::MAX) {
                0 => HoldLine::Held,
                working => HoldLine::Waiting { working },
            };
            return Some((line, (roster, Some(working))));
        }
        if roster.changed().await.is_err() {
            return None;
        }
    }
}

/// A session changes only into a scarf its garden picks. Its garden is this machine's wherever the
/// session runs, so this is asked here. A session or scarf nobody has is `move_to`'s to refuse.
fn wears_what_its_garden_picks(c: &Composed, input: &tend_wire::r#gen::types::SessionsMoveInput) -> Result<(), Refusal> {
    let (Some(session), Ok(scarf)) = (c.joined.find(&SessionRef::new(input.id.as_str())), ScarfId::parse(&input.station_id)) else { return Ok(()) };
    if session.host != c.here {
        return Ok(());
    }
    gardens_of(c)?.holds(&session.garden, &scarf)
}

/// The person's spawn in the garden it names, on the machine it names: here, or on a machine this
/// one links to.
async fn spawn_on(c: &Composed, on: next::SpawnOn) -> Result<SpawnAnswer, Refusal> {
    let scarf = ScarfId::parse(&on.spawn.station_id).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: error.to_string() })?;
    lives_on(c, &on.garden, &on.machine)?;
    if on.machine == c.here.as_str() {
        gardens_of(c)?.holds(&on.garden, &scarf)?;
        return c.sessions.spawn_in(on.garden, on.spawn).await;
    }
    if far_garden(c, &on.garden)?.is_none() {
        gardens_of(c)?.holds(&on.garden, &scarf)?;
    }
    let links = c.links.borrow().clone();
    let link = MachineId::parse(&on.machine).ok().and_then(|m| links.get(&m).cloned());
    let Some(link) = link else {
        let known = std::iter::once(c.here.as_str()).chain(links.keys().map(MachineId::as_str));
        let closest = next::closest(&on.machine, known);
        return Err(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("this machine links to no machine {}", on.machine) });
    };
    let machine = on.machine.clone();
    lookup::forward::<next::SessionsSpawnOn>(&link, &Hand::Person, &machine, on).await
}

/// The person's `sessions.show`: every live session is listed already, so it lists nothing new;
/// one that has ended is gone.
/// shortcut: no session is spawned unlisted yet, so a live one answers at once, until a spawn's
/// `unlisted` is kept.
pub(crate) fn shown(records: &tend_sessions::Sessions, id: &str) -> Result<Empty, Refusal> {
    let gone = Refusal { kind: RefusalKind::Gone, why: format!("{id} has ended") };
    match records.find(&SessionRef::new(id)) {
        Some(_) => Ok(Empty {}),
        None if records.ended(&SessionRef::new(id)) => Err(gone),
        None => Err(Refusal { kind: RefusalKind::Unknown { closest: Vec::new() }, why: format!("no session {id}") }),
    }
}

/// How many board fills and given files the record of `s`, live or ended, still holds.
pub(crate) fn holdings(records: &tend_sessions::Sessions, s: &SessionId) -> Result<Holdings, Refusal> {
    let view =
        records.get(&SessionRef::from(s)).ok_or_else(|| Refusal { kind: RefusalKind::Unknown { closest: Vec::new() }, why: format!("no session {s}") })?;
    let count = |held: fn(&Holding) -> bool| u32::try_from(view.holdings.iter().filter(|holding| held(holding)).count()).unwrap_or(u32::MAX);
    Ok(Holdings { fills: count(|holding| matches!(holding, Holding::Fill(..))), files: count(|holding| matches!(holding, Holding::File(_))) })
}

/// `stations.configure`: Home's choice of each setting the station's scarf declares, by its name
/// inside the scarf (`repository` is `builder.repository`), each through D13's one write.
async fn configure(settings: &Settings, input: StationsConfigureInput) -> Result<Empty, Refusal> {
    for (name, value) in input.values {
        let id = SettingId::parse(format!("{}.{name}", input.name)).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: error.to_string() })?;
        if let Answer::Refused(refusal) = settings.write(Scope::Home, &id, &[], value).await {
            return Err(refusal);
        }
    }
    Ok(Empty {})
}

/// A session's `files.give`, through D29: the person gets a copy, held in its record until it ends.
async fn give(desk: &Desk, caller: &SessionId, path: &Path) -> Result<GiveReceipt, Refusal> {
    let given = desk.give(caller, path).await?;
    let id = given.path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(GiveReceipt { id, name: given.name, bytes: given.bytes.into() })
}

/// D21 over the shipped templates (D14) and the scarf book, filling the board of the session that
/// draws.
fn boards_on(
    writer: &Arc<Writer>,
    records: &Arc<tend_sessions::Sessions>,
    templates: &Arc<Templates>,
    book: &Arc<Registry>,
    captures: &Arc<Captures>,
) -> Arc<Boards> {
    Arc::new(Boards::new(writer.clone(), records.clone(), templates.clone(), book.clone(), captures.clone()))
}

/// Where a board drawn as an image is kept for the agent that asked, one file per board.
fn board_images(install: &Install) -> PathBuf {
    install.data_dir.join("board-images")
}

/// Knitting (T20) on `parts`: its toolset, knowing every tool and scarf compiled in, the tools an
/// agent scarf picks (all a proposal may combine) and the person's
/// library in the install's data folder, and each scarf the person locked in there, read as it is
/// now; what it reads is picked by its garden alone. A folder that makes no scarf is logged and left.
async fn knit_in(w: &World, install: &Install, parts: &mut Parts) -> BTreeMap<GardenId, Vec<ScarfId>> {
    let known = tool_knit::Known {
        tools: parts.toolsets.iter().flat_map(|toolset| toolset.tools.iter().map(|tool| tool.id())).collect(),
        pickable: parts.scarves.iter().filter(|scarf| !scarf.code_only).flat_map(|scarf| scarf.tools.iter().cloned()).collect(),
        scarves: parts.scarves.iter().map(|scarf| scarf.id.clone()).collect(),
        library: install.data_dir.join("library"),
    };
    let (made, left) = tool_knit::knitted(w.files.as_ref(), &known).await;
    for why in left {
        tracing::warn!(%why, "a folder in the person's library makes no scarf");
    }
    parts.toolsets.push(tool_knit::toolset(known));
    parts.scarves.push(scarf_knitting::scarf());
    let mut knitted: BTreeMap<GardenId, Vec<ScarfId>> = BTreeMap::new();
    for made in made {
        knitted.entry(made.garden).or_default().push(made.scarf.id.clone());
        parts.scarves.push(made.scarf);
    }
    knitted
}

/// What D11 is opened on besides the writer: this install's conversations (D5), its routes (D6)
/// and its worktree root (D15), each in the install's data folder.
pub(crate) struct Opened {
    conversations: Conversations,
    /// How each conversation's program is switched, once D11's launcher stands.
    switcher: Arc<Switcher>,
    models: Arc<Models>,
    root: Root,
}

pub(crate) async fn opened(w: &World, install: &Install, setup: Setup, programs: Vec<Arc<dyn Program>>) -> Result<Opened, ComposeFault> {
    let switcher = Arc::new(Switcher::default());
    let conversations = Conversations::new(w.clone(), install.data_dir.join("conversations"), switcher.clone());
    let catalog = standing::ProgramCatalogs::new(w.clone(), install.data_dir.clone(), programs);
    let models = Models::open(w.clone(), install.data_dir.join("models.json"), setup, Arc::new(catalog));
    let models = Arc::new(models.await.map_err(ComposeFault::Models)?);
    let root = Root::parse(&install.worktrees).map_err(|error| ComposeFault::Worktrees(format!("{error:?}")))?;
    Ok(Opened { conversations, switcher, models, root })
}

/// The Home setting that holds every agent's ladder: the route each starts on, then the routes it
/// falls back through.
pub const AGENTS: &str = "models.agents";

/// The Home setting that holds the ladders for sets of scarves; a scarf none names stays on `AGENTS`.
pub const LADDERS: &str = "models.ladders";

/// What declares Home's routing as a setting, so Settings shows it and the person changes it there.
pub(crate) fn routing() -> Result<Toolset, tend_wire::next::IdError> {
    let agents = tend_sdk::SettingDecl {
        id: SettingId::parse(AGENTS)?,
        label: "The route every agent starts on, then each it falls back to".to_owned(),
        default: serde_json::json!([{ "program": "claude-code", "credential": "own" }]),
        control: tend_sdk::Control::Json,
    };
    let ladders = tend_sdk::SettingDecl {
        id: SettingId::parse(LADDERS)?,
        label: "Ladders for sets of scarves: each its name, the scarves it serves and its routes".to_owned(),
        default: serde_json::json!([]),
        control: tend_sdk::Control::Json,
    };
    Ok(Toolset { id: tend_sdk::ToolsetId::parse("models")?, tools: Vec::new(), settings: vec![agents, ladders], secrets: Vec::new() })
}

/// Every composed program on its own sign-in: the credentials this machine has.
/// shortcut: no account home or key tag, until D13 holds Home's credentials.
pub(crate) fn own_sign_ins(parts: &Parts) -> Setup {
    let own = |program: &Arc<dyn Program>| tend_models::Route { program: program.name(), credential: tend_models::Credential::Own, model: None, effort: None };
    let credentials =
        parts.programs.iter().map(|program| tend_models::CredentialSetup { account: tend_models::Account::of(&own(program)), resets: Vec::new() });
    Setup { credentials: credentials.collect(), ladders: Vec::new(), fences: BTreeMap::new() }
}

/// This install's conversations, and D11 following their turns: its records in the state document
/// `state`, each session's launch folder in the install's data
/// folder, and each spawn's worktree of the repository its scarf's setting names in `settings`;
/// with the switcher D5 relaunches a program through, for the launcher to serve.
pub(crate) fn records_on(
    w: &World,
    install: &Install,
    opened: Opened,
    parts: &Parts,
    state: Arc<Writer>,
    settings: &Arc<Settings>,
) -> (Conversations, tend_sessions::Sessions, Arc<Switcher>) {
    if let Err(refusal) = standing::write_ladders(&opened.models, settings, &parts.garden, sessions::wearable(parts).into_keys().collect()) {
        tracing::warn!(why = refusal.why, "Home's {AGENTS} setting serves no agent; every start that names no program is refused until it is changed");
    }
    let settings = settings.clone();
    let records = tend_sessions::Sessions::new(tend_sessions::Parts {
        world: w.clone(),
        writer: state,
        machine: parts.machine.clone(),
        worktrees: Arc::new(Worktrees::new(parts.repo.clone(), opened.root)),
        models: opened.models,
        turns: Arc::new(opened.conversations.clone()),
        launches: install.data_dir.join("launches"),
        never_idle: parts.home_tendy.iter().map(|home| home.scarf.clone()).collect(),
        repositories: Arc::new(move |scarf: &ScarfId, garden: &GardenId| repository(&settings, scarf, garden)),
    });
    (opened.conversations, records, opened.switcher)
}

/// The repository a session of `scarf` in `garden` works in: the one its `repository` setting
/// names, none while it names none.
fn repository(settings: &Settings, scarf: &ScarfId, garden: &GardenId) -> Result<Option<Remote>, Refusal> {
    let Ok(setting) = SettingId::parse(format!("{scarf}.repository")) else { return Ok(None) };
    let remote = match settings.read::<Option<String>>(garden, &setting) {
        Ok(Some(remote)) => remote,
        Ok(None) | Err(Refusal { kind: RefusalKind::Unknown { .. }, .. }) => return Ok(None),
        Err(refusal) => return Err(refusal),
    };
    Remote::parse(&remote).map(Some).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: format!("{setting} names no repository: {error}") })
}

/// D7 on the reports kept in the install's data folder, knowing `build`'s commits.
async fn diagnostics(w: &World, install: &Install, build: BuildInfo) -> Result<Diagnostics, ComposeFault> {
    let opened = Diagnostics::open(install.data_dir.join("reports"), w.clone(), Arc::new(ProcessCpu), build);
    opened.await.map_err(ComposeFault::Diagnostics)
}

/// D7's groups as `logs.groups` answers them, all this machine's: one subject each.
pub(crate) fn log_groups(here: &MachineId, groups: Vec<tend_diagnostics::LogGroup>) -> LogsGroupsAnswer {
    let groups = groups
        .into_iter()
        .map(|group| {
            let (first_at, last_at) = (group.first.to_string(), group.last.to_string());
            let kind = match group.kind {
                LogKind::Fault | LogKind::Refused(_) => LogGroupKind::Error,
                // shortcut: the wire has no warning kind, so cut-off work reads as a stall, until C2 names one.
                LogKind::Stall | LogKind::Busy | LogKind::CutOff => LogGroupKind::Stall,
            };
            tend_wire::r#gen::types::LogGroup {
                key: format!("{:?}/{}/{}", group.kind, group.reason, group.subject),
                kind,
                message: group.words,
                detail: vec![group.reason.to_owned()],
                count: group.count.into(),
                first_at: first_at.clone(),
                last_at: last_at.clone(),
                subjects: vec![LogSubject { id: group.subject, count: group.count.into(), first_at, last_at }],
                more_subjects: 0.into(),
            }
        })
        .collect();
    LogsGroupsAnswer { hosts: vec![LogsGroupsAnswerHostsItem { machine: here.to_string(), local: true, groups }], unreachable: Vec::new() }
}

/// D17's procedures, each answered with the gateway as it is after the press.
fn serve_phones(server: &mut Server, served: &Served) {
    served.handle::<devices::Pair, _, _>(server, |c, _| async move { Ok(c.phones.show_code()) });
    served.handle::<devices::Revoke, _, _>(server, |c, input: DevicesRevokeInput| async move {
        match c.phones.revoke(&DeviceId::new(input.id)).await {
            Answer::Refused(refusal) => Err(refusal),
            Answer::Done(_) | Answer::Queued(_) => Ok(c.phones.status()),
        }
    });
    served.handle::<gateway::Status, _, _>(server, |c, _| async move { Ok(c.phones.status()) });
    served.handle::<gateway::Configure, _, _>(server, |c, input: GatewayConfigureInput| async move { c.phones.configure(input.enabled).await });
    served.handle::<gateway::Rekey, _, _>(server, |c, _| async move { c.phones.rekey().await });
}

pub(crate) fn unwired(what: &str) -> Refusal {
    Refusal { kind: RefusalKind::Unreachable, why: format!("not wired yet: {what}") }
}

/// The gate's judgment of a program's own call, as its hook answers the program: `text` is what
/// the agent reads. Tend stops the turn itself at the refusal limit, so the hook never does.
fn judged(judgment: Judgment) -> ProgramJudgment {
    let (verdict, reason, text) = match judgment {
        Judgment::Verdict(Verdict::Allow { reason, .. }) => (ProgramJudgmentVerdict::Allowed, reason.clone(), reason),
        Judgment::Verdict(Verdict::Refuse { reason, .. }) => {
            (ProgramJudgmentVerdict::Refused, reason.clone(), format!("Tend's Safety gate refused this call: {reason}"))
        }
        Judgment::Verdict(Verdict::Unavailable { why }) => {
            (ProgramJudgmentVerdict::Unavailable, why.clone(), format!("Tend could not judge this call, so it did not run: {why}"))
        }
        Judgment::Pending { why } => (ProgramJudgmentVerdict::Pending, why.clone(), why),
    };
    ProgramJudgment { verdict, reason, text, stops_turn: false }
}

/// D3's checker, which D28 asks. The gate is built before the runtime it judges for, so the
/// runtime's checker is set once the runtime is, and held weakly: the runtime holds the gate.
#[derive(Default)]
struct RuntimeChecker(OnceLock<Weak<dyn Checker>>);

impl Checker for RuntimeChecker {
    fn check(&self, call: GatedCall) -> BoxFuture<'_, Verdict> {
        match self.0.get().and_then(Weak::upgrade) {
            Some(checker) => async move { checker.check(call).await }.boxed(),
            None => futures::future::ready(Verdict::Unavailable { why: "the runtime is not serving".to_owned() }).boxed(),
        }
    }
}

/// The MCP endpoint's tools, which D23 runs each monitor's check through. The monitors are built
/// before the runtime whose verbs they serve, so the tools are set once the endpoint's are, and held
/// weakly: the endpoint holds the runtime, which holds the monitors.
#[derive(Default)]
struct LateTools(OnceLock<Weak<dyn McpTools>>);

impl McpTools for LateTools {
    fn list(&self, caller: &SessionId) -> ToolListing {
        self.0.get().and_then(Weak::upgrade).map(|tools| tools.list(caller)).unwrap_or_default()
    }

    fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        match self.0.get().and_then(Weak::upgrade) {
            Some(tools) => {
                let (caller, tool) = (caller.clone(), tool.clone());
                async move { tools.call(&caller, &tool, input).await }.boxed()
            }
            None => futures::future::ready(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "the daemon's tools are not serving".to_owned() }))
                .boxed(),
        }
    }

    fn check(&self, caller: &SessionId, repeat: &Repeat, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        match self.0.get().and_then(Weak::upgrade) {
            Some(tools) => {
                let (caller, repeat, tool) = (caller.clone(), repeat.clone(), tool.clone());
                async move { tools.check(&caller, &repeat, &tool, input).await }.boxed()
            }
            None => futures::future::ready(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "the daemon's tools are not serving".to_owned() }))
                .boxed(),
        }
    }
}

/// The MCP endpoint's tools: D19 lists what the calling session's scarf picks now, and each call
/// goes to D3 as the calling session wears now.
struct SessionTools {
    runtime: Runtime,
    /// The checker the gate asks, alive while the runtime serves.
    _asked: Arc<dyn Checker>,
    book: Arc<Registry>,
    roster: watch::Receiver<Arc<Roster>>,
    sessions: Arc<Sessions>,
}

impl McpTools for SessionTools {
    fn list(&self, caller: &SessionId) -> ToolListing {
        let roster = self.roster.borrow().clone();
        tend_admission::listing(caller, &roster, self.book.as_ref())
    }

    fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        let caller: Option<Caller> = self.sessions.caller(caller);
        let tool = tool.clone();
        async move {
            match caller {
                Some(caller) => self.runtime.call(caller, &tool, input).await,
                None => Answer::Refused(Refusal { kind: RefusalKind::Gone, why: "no session here speaks for that credential".to_owned() }),
            }
        }
        .boxed()
    }

    fn check(&self, caller: &SessionId, repeat: &Repeat, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        let caller: Option<Caller> = self.sessions.caller(caller);
        let (repeat, tool) = (repeat.clone(), tool.clone());
        async move {
            match caller {
                Some(caller) => self.runtime.check(caller, &repeat, &tool, input).await,
                None => Answer::Refused(Refusal { kind: RefusalKind::Gone, why: "no session here speaks for that credential".to_owned() }),
            }
        }
        .boxed()
    }
}

/// Each verb handed to the module that owns it, as the caller's hand: starts and ends to D11, mail
/// to D26 (each refusal logged in D7's groups), asks and their withdrawals to D27, a session's
/// monitors added, listed and removed to D23, its draws to D21, and hand-offs to the holder D20
/// resolves.
struct ComposedVerbs {
    /// The scarf whose rule answers the gate, which starts its reviewer in any garden.
    judging: Option<ScarfId>,
    /// The linked machines' gardens, where a hand-off to one goes.
    joined: Arc<lookup::Joined>,
    sessions: Arc<Sessions>,
    mail: Arc<Mail>,
    diagnostics: Diagnostics,
    asks: Arc<Asks>,
    monitors: Arc<Monitors>,
    boards: Arc<Boards>,
    /// D14, which a suggested garden's template must name.
    templates: Arc<Templates>,
    /// D31, where a session replies on and resolves the threads on its own pages.
    comments: Arc<Comments>,
    /// D20, which resolves who a hand-off reaches, or why the standing gardens could not be written.
    gardens: Result<Arc<Gardens>, Refusal>,
    /// D24, set once it is composed over the runtime these verbs serve, and held weakly: the
    /// Tendies hold the runtime, which holds these verbs.
    tendies: Arc<OnceLock<Weak<Tendies>>>,
    /// D16, whose memory floor a station's start asks (`Cx::memory_ask`).
    machines: Arc<Machines>,
    /// This machine and the ones it links to, which `Verb::Machines` reads.
    here: MachineId,
    links: Links,
    /// D29, where a session's gives and reveals go.
    desk: Arc<Desk>,
    /// Where a board drawn as an image is kept for the agent that asked.
    board_images: PathBuf,
    /// D33's runs a session starts with a tool, set once they are composed over the runtime these
    /// verbs serve, and held weakly as `tendies` is.
    workflows: Arc<OnceLock<Weak<runs::Started>>>,
    /// The runtime these verbs serve, set once it is composed and held weakly as `tendies` is: what
    /// a garden's plan shows is read through it.
    runtime: Arc<OnceLock<tend_runtime::WeakRuntime>>,
    w: World,
}

impl ComposedVerbs {
    /// A start the caller keys, asked of D16's memory floor as an automatic one, in the caller's
    /// own name, so two callers' keys never meet.
    async fn memory(&self, caller: &Caller, call: tend_sdk::MemoryCall) -> Answer {
        use tend_sdk::MemoryCall;
        let owner = match &caller.who {
            Hand::Session(session) => session.to_string(),
            Hand::Tendy(tendy) => format!("tendy {tendy}"),
            Hand::Person => "the person".to_owned(),
            Hand::Tend => "Tend".to_owned(),
            Hand::Machine(machine) => format!("machine {machine}"),
        };
        let done = match call {
            MemoryCall::Ask { key, bytes } => {
                let ask = tend_machines::MemoryAsk { owner, key: key.clone(), bytes, by: tend_machines::StartedBy::Automatic };
                match self.machines.admit(ask).await {
                    tend_machines::Admission::Admitted => Done::new("admitted", true).with("key", key),
                    tend_machines::Admission::Waiting { ahead } => Done::new("admitted", false).with("key", key).with("ahead", ahead),
                }
            }
            MemoryCall::Settle { key } => {
                self.machines.settle(&owner, &key);
                Done::new("settled", key)
            }
            MemoryCall::Withdraw { key } => {
                self.machines.withdraw(&owner, &key);
                Done::new("withdrawn", key)
            }
            MemoryCall::Ahead { key } => {
                self.machines.ahead(&key);
                Done::new("ahead", key)
            }
        };
        Answer::Done(done)
    }

    /// Fills `region` of the caller's own board with `fill`, D21 refusing a region its template keeps.
    async fn draw(&self, caller: &Caller, region: RegionId, fill: Fill) -> Answer {
        match &caller.who {
            Hand::Session(s) => self.boards.fill(s, &region, fill).await,
            Hand::Tendy(t) => match fill {
                Fill::View(view) => self.boards.fill_tendy(t, &caller.scarf, &region, view).await,
                Fill::Page { .. } => Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: "a code Tendy draws views, never a page".to_owned() }),
            },
            Hand::Person | Hand::Tend | Hand::Machine(_) => {
                Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "only a session or a code Tendy draws on its own board".to_owned() })
            }
        }
    }

    /// Sends the caller's mail through D26; a refusal is logged under the address it names.
    async fn mail(&self, caller: &Caller, to: SessionId, body: String) -> Answer {
        let address = to.to_string();
        let sent = self.mail.send(caller.who.clone(), to, Message::new(body)).await;
        if let Answer::Refused(refusal) = &sent {
            self.diagnostics.log(LogEntry::refused("mail.send", &address, refusal));
        }
        sent
    }

    /// Raises `ask` as the caller's own under an id minted here, whatever id and asker it names.
    async fn ask(&self, caller: &Caller, mut ask: tend_sdk::Ask) -> Answer {
        ask.id = match tend_sdk::AskId::parse(format!("ask-{}", self.w.ids.mint())) {
            Ok(id) => id,
            Err(error) => return Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("no ask id could be minted: {error}") }),
        };
        match self.asks.raise(&caller.who, ask).await {
            Ok(id) => {
                if let (Hand::Tendy(tendy), Some(tendies)) = (&caller.who, self.tendies()) {
                    tendies.asked(tendy, id.clone());
                }
                Answer::Queued(Condition { waits_for: "the person to answer".to_owned(), on: Waits::Ask(id) })
            }
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// Hands `work` to the holder of `to` in `garden`, as D20 resolves it: one it started or
    /// revived is launched here with the work's brief as its first words, one it reached is mailed
    /// the brief; the answer names the holder and how.
    async fn hand_off(&self, caller: &Caller, garden: GardenId, to: tend_sdk::RoleName, work: tend_sdk::Work) -> Answer {
        let gardens = match &self.gardens {
            Ok(gardens) => gardens,
            Err(refusal) => return Answer::Refused(refusal.clone()),
        };
        if gardens.picks(&garden).is_err() {
            let host = match self.joined.garden_host(&garden) {
                Ok(host) => host,
                Err(refusal) => return Answer::Refused(refusal),
            };
            if let Some((_, link)) = host {
                let handed = lookup::HandedOff { garden, to, title: work.title, brief: work.brief.text };
                return lookup::hand_off_there(&link, &caller.who, &handed).await;
            }
            if let Hand::Session(sender) = &caller.who
                && let Some(answer) = self.mail.hand_up_work(sender, garden.clone(), to.clone(), work.clone()).await
            {
                return answer;
            }
        }
        let resolved = match gardens.resolve(&garden, &to, &work.brief).await {
            Ok(resolved) => resolved,
            Err(refusal) => return Answer::Refused(refusal),
        };
        let holder = resolved.holder().clone();
        let taken = match &resolved {
            Resolved::Reached(_) => match self.mail(caller, holder.clone(), work.brief.text).await {
                Answer::Refused(refusal) => Err(refusal),
                Answer::Done(_) | Answer::Queued(_) => Ok(()),
            },
            Resolved::Revived(_) => self.sessions.take_up(&holder, &work.brief, &caller.who, true).await,
            Resolved::Started(_) | Resolved::Replaced { .. } => self.sessions.take_up(&holder, &work.brief, &caller.who, false).await,
        };
        let kept = match (&caller.who, taken) {
            (Hand::Tendy(_), Ok(())) if garden == caller.garden => self.sessions.handed(&holder, &caller.who).await,
            (_, taken) => taken,
        };
        kept.map_or_else(Answer::Refused, |()| resolved.answer(&to))
    }

    /// This machine's code Tendies and log groups, then each linked machine's; one that does not
    /// answer is named with why.
    async fn machines_read(&self, caller: &Caller) -> Answer {
        let Some(tendies) = self.tendies() else {
            return Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "the Tendies are not up yet".to_owned() });
        };
        let flat = |answer: LogsGroupsAnswer| answer.hosts.into_iter().flat_map(|host| host.groups).collect();
        let mut read = vec![next::MachineRead::Read {
            machine: self.here.to_string(),
            tendies: tendies.list(),
            groups: flat(log_groups(&self.here, self.diagnostics.groups())),
        }];
        let links = self.links.borrow().clone();
        read.extend(
            futures::future::join_all(links.iter().map(|(machine, link)| async move {
                let name = machine.to_string();
                let no_input = tend_wire::r#gen::types::NoInput {};
                let far = futures::future::try_join(
                    lookup::forward::<next::TendiesList>(link, &caller.who, &name, no_input.clone()),
                    lookup::forward::<logs::Groups>(link, &caller.who, &name, no_input),
                );
                match far.await {
                    Ok((tendies, answer)) => next::MachineRead::Read { groups: flat(answer), machine: name, tendies },
                    Err(refusal) => next::MachineRead::Unread { machine: name, why: refusal.why },
                }
            }))
            .await,
        );
        match serde_json::to_value(&read) {
            Ok(machines) => Answer::Done(Done::new("machines", machines)),
            Err(error) => Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: error.to_string() }),
        }
    }

    /// The person's library, from the caller's own board: only a session saves, and only from its
    /// own board, into the garden it stands in's name. Every caller reads what it holds, and the code
    /// Tendies standing in its garden with the regions each draws, which a saved region may show.
    async fn library(&self, caller: &Caller, call: tend_sdk::LibraryCall) -> Answer {
        use tend_sdk::LibraryCall;
        let saving = |what: &str| {
            Answer::Refused(Refusal {
                kind: RefusalKind::Denied,
                why: format!("only an agent saves {what} from its own board: a code Tendy's board is its rules'"),
            })
        };
        let standing = self.tendies().map(|tendies| tendies.list()).unwrap_or_default();
        let here = self.boards.standing(standing.into_iter().filter(|tendy| tendy.garden == caller.garden));
        match (call, &caller.who) {
            (LibraryCall::SaveTemplate { name, sources }, Hand::Session(s)) => self.boards.save_template(s, &caller.garden, &name, sources, &here).await,
            (LibraryCall::SaveComponent { region, name, source }, Hand::Session(s)) => {
                self.boards.save_component(s, &caller.garden, &region, &name, source, &here).await
            }
            (LibraryCall::Place { region, component }, Hand::Session(s)) => self.boards.place(s, &region, &component, &here).await,
            (LibraryCall::Join { component, template }, Hand::Session(s)) => self.boards.join(s, &caller.garden, &component, &template, &here).await,
            (LibraryCall::SaveTemplate { .. }, _) => saving("a template"),
            (LibraryCall::SaveComponent { .. }, _) => saving("a component"),
            (LibraryCall::Place { .. }, _) => saving("a placed component"),
            (LibraryCall::Join { .. }, _) => saving("a template's component"),
            (LibraryCall::List, _) => {
                let saved = self.templates.list().into_iter().filter(|template| template.from.is_some()).map(|template| {
                    let uses: Vec<String> = template.uses().map(ToString::to_string).collect();
                    serde_json::to_value(&template).map(|mut shown| {
                        shown["uses"] = serde_json::Value::from(uses);
                        shown
                    })
                });
                let listed = saved
                    .collect::<Result<Vec<_>, _>>()
                    .and_then(|saved| Ok((saved, serde_json::to_value(self.templates.components())?, serde_json::to_value(&here)?)));
                match listed {
                    Ok((templates, components, tendies)) => {
                        Answer::Done(Done::new("templates", templates).with("components", components).with("tendies", tendies))
                    }
                    Err(error) => Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: error.to_string() }),
                }
            }
        }
    }

    /// What the caller says of gardens, kept for the person: nothing is made or closed here.
    async fn gardens_call(&self, caller: &Caller, call: tend_sdk::GardensCall) -> Answer {
        let gardens = match &self.gardens {
            Ok(gardens) => gardens,
            Err(refusal) => return Answer::Refused(refusal.clone()),
        };
        let at = self.w.clock.wall();
        match call {
            tend_sdk::GardensCall::SuggestOn { new, template, why } => {
                let known = self.templates.list();
                if !known.iter().any(|shown| shown.id == template) {
                    let closest = next::closest(template.as_str(), known.iter().map(|shown| shown.id.as_str()));
                    return Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no template is called {template}") });
                }
                gardens.suggest(new, template, why, caller, at).await
            }
            tend_sdk::GardensCall::EndMet { garden, why } => gardens.met(&garden, why, caller, at).await,
            tend_sdk::GardensCall::Note { garden, kind, text } => gardens.note(&garden, kind, text, caller, at).await,
            tend_sdk::GardensCall::Read { garden } => self.garden_read(gardens, caller, &garden),
        }
    }

    /// `g` as its board shows it, with the plan it keeps and every session working in it, for a hand
    /// that may read it (`Roster::reads`): Home's Tendy reads every garden, any other hand only its own.
    fn garden_read(&self, gardens: &Gardens, caller: &Caller, g: &GardenId) -> Answer {
        if !Roster::reads(&caller.scarf, &caller.garden, g) {
            let why = format!("{} reads only its own garden; {g} is Home's to read", caller.garden);
            return Answer::Refused(Refusal { kind: RefusalKind::Denied, why });
        }
        let all = gardens.list();
        let Some(garden) = all.iter().find(|garden| garden.id == *g).cloned() else {
            let closest = next::closest(g.as_str(), all.iter().map(|garden| garden.id.as_str()));
            return Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no garden is called {g}") });
        };
        let plan = self.runtime.get().and_then(tend_runtime::WeakRuntime::upgrade).and_then(|runtime| catalog::plan_of(&runtime, g, &garden.scarves));
        let roster = self.joined.local();
        let sessions: Vec<Value> = roster
            .entries
            .iter()
            .filter(|entry| entry.garden == *g)
            .map(|entry| serde_json::json!({ "id": entry.id, "callsign": entry.callsign, "scarf": entry.scarf, "state": entry.state }))
            .collect();
        match serde_json::to_value(next::Garden { plan, ..garden }) {
            Ok(garden) => Answer::Done(Done::new("garden", garden).with("sessions", sessions)),
            Err(error) => Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: error.to_string() }),
        }
    }

    fn tendies(&self) -> Option<Arc<Tendies>> {
        self.tendies.get().and_then(Weak::upgrade)
    }

    /// D27's answer to the caller's withdrawal or close of `ask`; a code Tendy's own ask settled so
    /// no longer waits on it (D24).
    fn settled(&self, caller: &Caller, ask: &tend_sdk::AskId, withdrawn: Answer) -> Answer {
        if let (Answer::Done(_), Hand::Tendy(tendy), Some(tendies)) = (&withdrawn, &caller.who, self.tendies()) {
            tendies.withdrawn(tendy, ask);
        }
        withdrawn
    }

    async fn monitor(&self, caller: &Caller, m: MonitorSpec) -> Answer {
        let owner = match &caller.who {
            Hand::Session(owner) => owner,
            Hand::Tendy(_) => return Answer::Refused(unwired("a code Tendy's monitor waits on D24")),
            Hand::Person | Hand::Tend | Hand::Machine(_) => {
                return Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "only a Tendy owns a monitor".to_owned() });
            }
        };
        match self.monitors.add(owner, m).await {
            Ok(monitor) => Answer::Done(Done::new("monitor", monitor.as_str())),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// `Verb::Start`, of a scarf `garden` picks, standing where the caller's own starts stand or in
    /// the garden it works in, which is Home only for a caller standing in Home. The checker always
    /// stands, so what the gate's own rules start needs no pick. A workflow's step (a start under a
    /// run's key) stands as its runner's helper yet may wear any scarf the garden the runner stands
    /// in picks, not only those its scarf lists for helpers (Brian, 2026-11-05).
    async fn start(&self, caller: &Caller, garden: GardenId, scarf: ScarfId, brief: tend_sdk::Brief, once: Option<String>) -> Answer {
        if scarf == next::HOME_SCARF && !matches!(caller.who, Hand::Person | Hand::Tend) {
            let why =
                format!("{} starts no session wearing {scarf}: Home's scarf reads every garden, so only the person starts one", tend_runtime::who(&caller.who));
            return Answer::Refused(Refusal { kind: RefusalKind::Denied, why });
        }
        let worked = self.gardens.as_ref().ok().and_then(|gardens| gardens.kept_path(&caller.garden).into_iter().next());
        let in_home_from_outside = garden == tend_gardens::HOME && caller.garden != tend_gardens::HOME;
        if garden != caller.starts_in() && (Some(&garden) != worked.as_ref() || in_home_from_outside) {
            let why = format!("{} starts nothing in {garden}: only in its own garden or the garden it works in", tend_runtime::who(&caller.who));
            return Answer::Refused(Refusal { kind: RefusalKind::Denied, why });
        }
        if self.judging.as_ref() == Some(&caller.scarf) {
            return self.sessions.start(caller, garden, scarf, brief, once).await;
        }
        let gardens = match &self.gardens {
            Ok(gardens) => gardens,
            Err(refusal) => return Answer::Refused(refusal.clone()),
        };
        let wears_from = match (&once, garden == caller.starts_in()) {
            (Some(_), true) => &caller.garden,
            _ => &garden,
        };
        match gardens.holds(wears_from, &scarf) {
            Ok(()) => self.sessions.start(caller, garden, scarf, brief, once).await,
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// Removes `monitor` for the caller, D23 refusing anyone but its owner or the person.
    async fn unmonitor(&self, caller: &Caller, monitor: &MonitorId) -> Answer {
        match self.monitors.remove(&caller.who, monitor).await {
            Ok(()) => Answer::Done(Done::new("removed", monitor.as_str())),
            Err(refusal) => Answer::Refused(refusal),
        }
    }
}

impl Verbs for ComposedVerbs {
    fn act<'a>(&'a self, caller: &'a Caller, verb: Verb) -> BoxFuture<'a, Answer> {
        match verb {
            Verb::Mail { to, body } => self.mail(caller, to, body).boxed(),
            Verb::Ask(ask) => self.ask(caller, ask).boxed(),
            Verb::Withdraw { ask, why } => async move { self.settled(caller, &ask, self.asks.withdraw(&ask, why, &caller.who).await) }.boxed(),
            Verb::Close { ask, why, answered_elsewhere } => {
                async move { self.settled(caller, &ask, self.asks.close(&ask, why, answered_elsewhere, &caller.who).await) }.boxed()
            }
            Verb::Monitor(m) => self.monitor(caller, m).boxed(),
            Verb::Unmonitor { monitor } => async move { self.unmonitor(caller, &monitor).await }.boxed(),
            Verb::Start { garden, scarf, brief, once } => self.start(caller, garden, scarf, brief, once).boxed(),
            Verb::End { session, why } => async move { self.sessions.end(caller, &session, why).await }.boxed(),
            Verb::Draw { region, view } => self.draw(caller, region, Fill::View(view)).boxed(),
            Verb::Page { region, page, body } => self.draw(caller, region, Fill::Page { page, body }).boxed(),
            Verb::Reply { thread, body } => async move { self.comments.reply(caller.who.clone(), &thread, body).await }.boxed(),
            Verb::Resolve { thread } => async move { self.comments.resolve(caller.who.clone(), &thread).await }.boxed(),
            Verb::HandOff { garden, to, work } => self.hand_off(caller, garden, to, work).boxed(),
            Verb::Gardens(call) => self.gardens_call(caller, call).boxed(),
            Verb::Library(call) => self.library(caller, call).boxed(),
            Verb::Machines => self.machines_read(caller).boxed(),
            Verb::Memory(call) => self.memory(caller, call).boxed(),
            Verb::Session(call) => self.session_call(caller, call).boxed(),
        }
    }

    /// A session's monitors that still run; a code Tendy owns none until D24.
    fn monitors(&self, caller: &Caller) -> Vec<(MonitorId, MonitorSpec)> {
        match &caller.who {
            Hand::Session(owner) => self.monitors.list(owner),
            Hand::Tendy(_) | Hand::Person | Hand::Tend | Hand::Machine(_) => Vec::new(),
        }
    }
}

#[cfg(test)]
mod sweep_tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use std::path::Path;

    use super::*;

    #[tokio::test]
    async fn each_garden_sweeps_on_what_it_reads_and_one_whose_choice_is_not_days_on_homes() {
        let fake = tend_world::World::fake();
        let (writer, _) = Writer::open(Path::new("/state"), &fake.world).await.unwrap();
        let settings = Settings::new(Arc::new(writer), &[sweeping().unwrap()], &[]).unwrap();
        let (quick, odd, plain) = (GardenId::parse("quick").unwrap(), GardenId::parse("odd").unwrap(), GardenId::parse("plain").unwrap());
        let idle = SettingId::from_static(IDLE_DAYS);
        settings.write(Scope::Garden(quick.clone()), &idle, &[], serde_json::json!(1)).await.into_done().unwrap();
        settings.write(Scope::Garden(odd.clone()), &idle, &[], serde_json::json!("soon")).await.into_done().unwrap();

        let windows = sweep_windows(&settings, &[quick.clone(), odd.clone(), plain.clone()]).unwrap();

        let days = |n: u64| Duration::from_secs(n * 86_400);
        assert_eq!(windows.home, tend_sessions::Window { archive: days(7), idle: days(3) });
        assert_eq!(windows.gardens[&quick], tend_sessions::Window { archive: days(7), idle: days(1) });
        assert_eq!(windows.gardens[&plain], windows.home);
        assert!(!windows.gardens.contains_key(&odd));
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use serde_json::json;
    use tend_programs::{Capabilities, FakeProgram};
    use tend_repo::FakeRepo;
    use tend_sdk::{SessionCall, TranscriptPage};

    use tend_wire::r#gen::types::{SessionsAbortInput, SessionsAnswerAskInput, SessionsAnswerAskInputSource, SessionsAnswerAskInputSourceKind};

    use super::*;

    fn parts(w: &World, far: TakeLanes) -> Parts {
        let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), w.clone()).compacting());
        let repo = Arc::new(FakeRepo::default());
        tracer::parts("test", MachineId::parse("mac").unwrap(), vec![program], PathBuf::from("/helper"), repo, far).unwrap()
    }

    /// A folder for an install, named without a dot: D15's worktree root under it has no dot-folder.
    fn folder() -> tempfile::TempDir {
        tempfile::Builder::new().prefix("tend-").tempdir().unwrap()
    }

    fn no_lanes() -> TakeLanes {
        Box::new(|| Ok(Box::pin(futures::stream::empty())))
    }

    #[tokio::test]
    async fn each_start_writes_a_fresh_app_credential_and_a_stop_removes_it() {
        let dir = folder();
        let fake = World::fake();
        let install = Install::under(dir.path());
        let compose_once = || compose(fake.world.clone(), install.clone(), parts(&fake.world, no_lanes()));
        let credential = app_credential(&install);

        let first = compose_once().await.unwrap();
        let minted = fake.world.files.read(&credential).await.unwrap();
        first.run(async {}).await.unwrap();
        assert_eq!(fake.world.files.read(&credential).await.unwrap_err().kind(), std::io::ErrorKind::NotFound, "a stopped daemon left its credential");

        std::fs::remove_file(&install.socket).unwrap();
        let second = compose_once().await.unwrap();
        assert_ne!(fake.world.files.read(&credential).await.unwrap(), minted, "a start reused the last start's credential");
        drop(second);
    }

    #[tokio::test]
    async fn a_daemon_on_an_install_whose_writer_another_holds_is_refused_once_its_patience_runs_out_and_takes_nothing() {
        let dir = folder();
        let fake = World::fake();
        let install = Install::under(dir.path());
        let (held, _) = Writer::open(&install.state_dir(), &fake.world).await.unwrap();
        let took: TakeLanes = Box::new(|| panic!("a daemon refused the install took its lanes"));

        let mut composing = std::pin::pin!(compose(fake.world.clone(), install.clone(), parts(&fake.world, took)));
        let refused = loop {
            // The daemon waits out D34's patience for the writer on the world's clock.
            if let Some(composed) = (&mut composing).now_or_never() {
                break composed.err().expect("a daemon composed on a writer another holds");
            }
            fake.clock.advance(Duration::from_millis(50));
            tokio::task::yield_now().await;
        };

        assert!(matches!(refused, ComposeFault::State(OpenRefusal::Held { .. })), "refused as {refused}, not as the state writer's holder");
        assert!(fake.world.files.read(&app_credential(&install)).await.is_err(), "a refused daemon wrote the app's credential");
        assert!(!install.socket.exists(), "a refused daemon serves the socket");
        drop(held);
    }

    #[tokio::test]
    async fn a_second_daemon_on_a_running_install_takes_over_keeping_the_apps_credential_and_the_first_stops_without_removing_it() {
        let dir = folder();
        let fake = World::fake();
        let install = Install::under(dir.path());
        let compose_once = || compose(fake.world.clone(), install.clone(), parts(&fake.world, no_lanes()));
        let credential = app_credential(&install);

        let first = compose_once().await.unwrap();
        let minted = fake.world.files.read(&credential).await.unwrap();
        let second = compose_once().await.expect("a newcomer did not take over from the running daemon");
        let handed = first.run(std::future::pending()).await;

        assert!(handed.is_ok(), "the first daemon did not stop once it handed over: {handed:?}");
        assert_eq!(fake.world.files.read(&credential).await.unwrap(), minted, "the app's credential changed across the handover");
        drop(second);
    }

    #[tokio::test]
    async fn a_dropped_daemon_lets_go_of_the_state_writer_at_once() {
        let dir = folder();
        let fake = World::fake();
        let install = Install::under(dir.path());
        let daemon = compose(fake.world.clone(), install.clone(), parts(&fake.world, no_lanes())).await.unwrap();

        drop(daemon);

        assert!(Writer::open(&install.state_dir(), &fake.world).await.is_ok(), "a dropped daemon still holds the state writer");
    }

    // traces: D32 test "After a handover every session returns to its prior state: a working session is revived and continues, a resting one stays resting"
    #[tokio::test]
    async fn a_daemon_composed_on_an_install_boots_every_session_its_record_holds_back_on_its_own_conversation() {
        let dir = folder();
        let fake = World::fake();
        let install = Install::under(dir.path());
        let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone()));
        let compose_once = || {
            let repo = Arc::new(FakeRepo::default());
            let parts = tracer::parts("test", MachineId::parse("mac").unwrap(), vec![program.clone()], PathBuf::from("/helper"), repo, no_lanes()).unwrap();
            compose(fake.world.clone(), install.clone(), parts)
        };
        let first = compose_once().await.unwrap();
        let app = String::from_utf8(fake.world.files.read(&app_credential(&install)).await.unwrap().to_vec()).unwrap();
        let person = tend_client::Client::for_app(install.socket.clone(), &app).unwrap();
        let conversation = tend_wire::r#gen::types::SessionsSpawnInputConversation {
            prompt: None,
            program: Some("claude-code".to_owned()),
            cwd: None,
            env: None,
            skills: None,
            model: None,
            thinking_level: None,
            seat: None,
            account: None,
            keep_alive: true,
        };
        let input = tend_wire::r#gen::types::SessionsSpawnInput {
            station_id: "builder".to_owned(),
            display_name: "kept".to_owned(),
            subtitle: None,
            refs: None,
            launch: None,
            conversation: Some(conversation),
            resting: None,
            link: None,
            parent: None,
            unlisted: None,
        };
        person.call::<wire::Spawn>(&input).await.unwrap();
        for _ in 0..100 {
            tokio::task::yield_now().await;
        }
        first.run(async {}).await.unwrap();

        let second = compose_once().await.unwrap();

        let launched = program.launches();
        assert_eq!(launched.len(), 2, "the boot relaunched its one session once: {launched:?}");
        assert_eq!(launched[1].folder, launched[0].folder, "relaunched outside its launch folder");
        assert!(matches!(launched[1].resume, Some(tend_programs::Resume::Continue(_))), "the boot started another conversation: {:?}", launched[1].resume);
        drop(second);
    }

    /// A fake program whose port reads `Bash` as its command and `Write` as an edit of its path.
    struct Reading(FakeProgram);

    impl Program for Reading {
        fn name(&self) -> tend_programs::ProgramName {
            self.0.name()
        }

        fn can(&self) -> Capabilities {
            self.0.can()
        }

        fn launch(&self, plan: tend_programs::LaunchPlan) -> BoxFuture<'_, Result<Box<dyn tend_programs::Running>, tend_programs::LaunchRefusal>> {
            self.0.launch(plan)
        }

        fn translate(&self, message: &str) -> Vec<tend_programs::ProgramEvent> {
            self.0.translate(message)
        }

        fn own_call(&self, tool: &str, input: &Value) -> Option<tend_programs::calls::OwnCall> {
            use tend_programs::calls::{CallKind, Reading as Read, read};
            Some(read(
                &[
                    ("Bash", Read::Shell { field: "command" }),
                    ("Write", Read::Call { kind: CallKind::Edit, field: "file_path", absent: None }),
                    ("Read", Read::Call { kind: CallKind::Read, field: "file_path", absent: None }),
                ],
                tool,
                input,
            ))
        }
    }

    #[tokio::test]
    async fn a_programs_own_call_from_its_hook_is_judged_by_the_safety_gate_on_the_persons_rules_as_its_session() {
        let dir = folder();
        let fake = World::fake();
        fake.env.set("HOME", "/home/person");
        let rules = json!({ "bash": { "allow": ["ls*"] }, "tend": { "edit": { "allow": ["{cwd}/*"], "denyAbsolute": ["*/.env"] } } });
        fake.world.files.write_atomic(Path::new("/home/person/permissions.json"), tend_world::Bytes::from(rules.to_string())).await.unwrap();
        let install = Install::under(dir.path());
        let program = reading(&fake);
        let (daemon, person) = judged(&fake, &install, program.clone()).await;
        let rules_file =
            StationsConfigureInput { name: "safety".to_owned(), values: BTreeMap::from([("rulesFile".to_owned(), json!("/home/person/permissions.json"))]) };
        person.call::<stations::Configure>(&rules_file).await.unwrap();
        let conversation = tend_wire::r#gen::types::SessionsSpawnInputConversation {
            prompt: None,
            program: Some("claude-code".to_owned()),
            cwd: Some("/work".to_owned()),
            env: None,
            skills: None,
            model: None,
            thinking_level: None,
            seat: None,
            account: None,
            keep_alive: true,
        };
        let input = tend_wire::r#gen::types::SessionsSpawnInput {
            station_id: "builder".to_owned(),
            display_name: "writer".to_owned(),
            subtitle: None,
            refs: None,
            launch: None,
            conversation: Some(conversation),
            resting: None,
            link: None,
            parent: None,
            unlisted: None,
        };
        person.call::<wire::Spawn>(&input).await.unwrap();
        let credential = program.0.launches()[0].mcp.env["TEND_SESSION_TOKEN"].clone();
        let session = tend_client::Client::for_session(install.socket.clone(), &credential).unwrap();
        let judge = |tool: &str, input: Value| {
            let input = PermissionsJudgeInput { door: "claude-code".to_owned(), tool: tool.to_owned(), input, cwd: Some("/work".to_owned()) };
            let session = &session;
            async move { session.call::<permissions::Judge>(&input).await.unwrap() }
        };

        let listed = judge("Bash", json!({ "command": "ls -la" })).await;
        let written = judge("Write", json!({ "file_path": "/work/hello.txt", "content": "hi" })).await;
        let secret = judge("Write", json!({ "file_path": "/work/.env", "content": "KEY=1" })).await;
        let other_door = session
            .call::<permissions::Judge>(&PermissionsJudgeInput { door: "pi".to_owned(), tool: "bash".to_owned(), input: json!({ "command": "ls" }), cwd: None })
            .await;

        assert_eq!((listed.verdict, listed.reason), (ProgramJudgmentVerdict::Allowed, "Matched ls*".to_owned()));
        assert_eq!((written.verdict, written.reason), (ProgramJudgmentVerdict::Allowed, "Matched {cwd}/*".to_owned()));
        assert_eq!(secret.verdict, ProgramJudgmentVerdict::Refused);
        assert!(secret.text.contains("Matched absolute deny */.env"), "{}", secret.text);
        assert!(other_door.is_err(), "a hook spoke for a program the session does not run: {other_door:?}");
        drop(daemon);
    }

    /// A daemon judging by the Safety gate on `fake`, and the person's client.
    async fn judged(fake: &tend_world::FakeWorld, install: &Install, program: Arc<Reading>) -> (Daemon, tend_client::Client) {
        let repo = Arc::new(FakeRepo::default());
        let parts = tracer::parts("test", MachineId::parse("mac").unwrap(), vec![program], PathBuf::from("/helper"), repo, no_lanes()).unwrap();
        let daemon = compose(fake.world.clone(), install.clone(), tracer::safety(parts)).await.unwrap();
        let app = String::from_utf8(fake.world.files.read(&app_credential(install)).await.unwrap().to_vec()).unwrap();
        let person = tend_client::Client::for_app(install.socket.clone(), &app).unwrap();
        (daemon, person)
    }

    /// Asks the gate about `tool` as a session `person` starts on `program`.
    async fn judge_as_new_agent(
        install: &Install,
        person: &tend_client::Client,
        program: &Reading,
        tool: &str,
        input: Value,
    ) -> tend_wire::r#gen::types::ProgramJudgment {
        let spawn = json!({ "stationId": "builder", "displayName": "writer", "conversation": { "program": "claude-code", "cwd": "/work", "keepAlive": true } });
        person.call::<wire::Spawn>(&serde_json::from_value(spawn).unwrap()).await.unwrap();
        let credential = program.0.launches().last().unwrap().mcp.env["TEND_SESSION_TOKEN"].clone();
        let session = tend_client::Client::for_session(install.socket.clone(), &credential).unwrap();
        let input = PermissionsJudgeInput { door: "claude-code".to_owned(), tool: tool.to_owned(), input, cwd: Some("/work".to_owned()) };
        session.call::<permissions::Judge>(&input).await.unwrap()
    }

    fn reading(fake: &tend_world::FakeWorld) -> Arc<Reading> {
        Arc::new(Reading(FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone())))
    }

    /// An install nothing has run on, on a fake world with a home.
    fn fresh() -> (tempfile::TempDir, tend_world::FakeWorld, Install) {
        let dir = folder();
        let fake = World::fake();
        fake.env.set("HOME", "/home/person");
        let install = Install::under(dir.path());
        (dir, fake, install)
    }

    async fn stopped(daemon: Daemon, install: &Install) {
        daemon.run(async {}).await.unwrap();
        std::fs::remove_file(&install.socket).unwrap();
    }

    fn starter_at(install: &Install) -> PathBuf {
        install.data_dir.join(tool_safety_rules::STARTER_AT)
    }

    #[tokio::test]
    async fn a_fresh_install_writes_its_starter_rules_and_its_first_agent_reads_by_them_and_is_refused_what_is_destructive() {
        let (_dir, fake, install) = fresh();
        let program = reading(&fake);
        let (daemon, person) = judged(&fake, &install, program.clone()).await;

        let written = fake.world.files.read(&starter_at(&install)).await.unwrap();
        assert_eq!(String::from_utf8_lossy(&written), tool_safety_rules::STARTER);
        let read = judge_as_new_agent(&install, &person, &program, "Read", json!({ "file_path": "/work/notes.md" })).await;
        assert_eq!(read.verdict, ProgramJudgmentVerdict::Allowed, "{}", read.text);
        let destroyed = judge_as_new_agent(&install, &person, &program, "Bash", json!({ "command": "rm -rf /work" })).await;
        assert_eq!(destroyed.verdict, ProgramJudgmentVerdict::Refused, "{}", destroyed.text);
        assert!(destroyed.text.contains("Matched absolute deny"), "{}", destroyed.text);
        drop(daemon);
    }

    #[tokio::test]
    async fn a_rules_file_already_where_the_starter_goes_is_kept_as_it_is() {
        let (_dir, fake, install) = fresh();
        let own = r#"{ "bash": { "allow": ["ls*"] } }"#;
        fake.world.files.write_atomic(&starter_at(&install), tend_world::Bytes::from(own)).await.unwrap();
        let program = reading(&fake);

        let (daemon, person) = judged(&fake, &install, program.clone()).await;

        let kept = fake.world.files.read(&starter_at(&install)).await.unwrap();
        assert_eq!(String::from_utf8_lossy(&kept), own);
        let read = judge_as_new_agent(&install, &person, &program, "Bash", json!({ "command": "ls" })).await;
        assert_eq!((read.verdict, read.reason), (ProgramJudgmentVerdict::Allowed, "Matched ls*".to_owned()));
        drop(daemon);
    }

    #[tokio::test]
    async fn the_persons_own_rules_file_stands_and_no_starter_is_written_beside_it() {
        let (_dir, fake, install) = fresh();
        fake.world.files.write_atomic(Path::new("/home/person/own.json"), tend_world::Bytes::from(r#"{ "bash": { "allow": ["ls*"] } }"#)).await.unwrap();
        let (daemon, person) = judged(&fake, &install, reading(&fake)).await;
        let own = StationsConfigureInput { name: "safety".to_owned(), values: BTreeMap::from([("rulesFile".to_owned(), json!("/home/person/own.json"))]) };
        person.call::<stations::Configure>(&own).await.unwrap();
        fake.world.files.remove(&starter_at(&install)).await.unwrap();
        stopped(daemon, &install).await;

        let program = reading(&fake);
        let (daemon, person) = judged(&fake, &install, program.clone()).await;

        assert_eq!(fake.world.files.kind(&starter_at(&install)).await.unwrap(), tend_world::FileKind::Missing, "a starter was written beside the person's own");
        let read = judge_as_new_agent(&install, &person, &program, "Bash", json!({ "command": "ls" })).await;
        assert_eq!((read.verdict, read.reason), (ProgramJudgmentVerdict::Allowed, "Matched ls*".to_owned()));
        drop(daemon);
    }

    #[tokio::test]
    async fn a_starter_the_person_deleted_stays_gone_and_the_gate_refuses_every_call_without_it() {
        let (_dir, fake, install) = fresh();
        let (daemon, _) = judged(&fake, &install, reading(&fake)).await;
        fake.world.files.remove(&starter_at(&install)).await.unwrap();
        stopped(daemon, &install).await;

        let program = reading(&fake);
        let (daemon, person) = judged(&fake, &install, program.clone()).await;

        assert_eq!(
            fake.world.files.kind(&starter_at(&install)).await.unwrap(),
            tend_world::FileKind::Missing,
            "the starter came back, so it was written twice"
        );
        let read = judge_as_new_agent(&install, &person, &program, "Read", json!({ "file_path": "/work/notes.md" })).await;
        assert_ne!(read.verdict, ProgramJudgmentVerdict::Allowed, "{}", read.text);
        assert!(read.text.contains("rules.json"), "the refusal does not say which file is gone: {}", read.text);
        drop(daemon);
    }

    /// What `person` reads Pantry's folder as, and whether it was chosen.
    async fn pantry_root(person: &tend_client::Client) -> (Value, bool) {
        let settings = person.call::<next::SettingsList>(&tend_wire::r#gen::types::NoInput {}).await.unwrap();
        let root = settings.iter().find(|listed| listed.setting.id == tool_databases::ROOT).unwrap();
        (root.setting.value.clone(), root.chosen)
    }

    #[tokio::test]
    async fn a_fresh_install_gives_pantry_a_folder_under_its_data_folder_and_says_so_in_settings() {
        let (_dir, fake, install) = fresh();

        let (daemon, person) = judged(&fake, &install, reading(&fake)).await;

        let folder = install.data_dir.join(tool_databases::ROOT_AT);
        assert_eq!(pantry_root(&person).await, (json!(folder), true));
        assert_eq!(fake.world.files.kind(&folder).await.unwrap(), tend_world::FileKind::Folder, "Pantry's folder was not made");
        drop(daemon);
    }

    #[tokio::test]
    async fn the_persons_own_pantry_folder_stands_across_a_restart() {
        let (_dir, fake, install) = fresh();
        let (daemon, person) = judged(&fake, &install, reading(&fake)).await;
        let own = next::SettingChoice { garden: tend_gardens::HOME, id: tool_databases::ROOT, path: Vec::new(), value: json!("/home/person/pool") };
        person.call::<next::SettingsWrite>(&own).await.unwrap();
        stopped(daemon, &install).await;

        let (daemon, person) = judged(&fake, &install, reading(&fake)).await;

        assert_eq!(pantry_root(&person).await, (json!("/home/person/pool"), true));
        drop(daemon);
    }

    /// R2's verbs over the sessions it holds, on the fake world.
    struct Composed {
        _dir: tempfile::TempDir,
        fake: tend_world::FakeWorld,
        parts: Parts,
        state: Arc<Writer>,
        records: Arc<tend_sessions::Sessions>,
        sessions: Arc<Sessions>,
        settings: Arc<Settings>,
        desk: Arc<Desk>,
        captures: Arc<Captures>,
        verbs: ComposedVerbs,
    }

    impl Composed {
        async fn new() -> Composed {
            let dir = folder();
            let fake = World::fake();
            let w = fake.world.clone();
            let parts = parts(&w, no_lanes());
            let install = Install::under(dir.path());
            let (state, _) = Writer::open(&install.state_dir(), &w).await.unwrap();
            let opened = opened(&w, &install, own_sign_ins(&parts), parts.programs.clone()).await.unwrap();
            let state = Arc::new(state);
            let settings = Arc::new(Settings::new(state.clone(), &parts.toolsets, &parts.scarves).unwrap());
            let (conversations, records, switcher) = records_on(&w, &install, opened, &parts, state.clone(), &settings);
            let records = Arc::new(records);
            let machines = Arc::new(Machines::new(w.clone(), install.clone(), watch::channel(BTreeMap::new()).0));
            let sessions =
                Sessions::new(w.clone(), &install, &parts, conversations.clone(), records.clone(), empty_board(&w), machines.clone(), settings.clone());
            switcher.serve(&sessions);
            let links: tend_link::Links = watch::channel(BTreeMap::new()).1;
            let mail = Arc::new(Mail::new(records.clone(), conversations.clone(), links.clone(), state.clone(), w.clone()));
            let asks = Arc::new(Asks::new(records.clone(), conversations, links, mpsc::unbounded_channel().0, state.clone(), w.clone()));
            let monitors =
                Arc::new(Monitors::new(records.clone(), Arc::new(LateTools::default()), mail.clone(), state.clone(), watch::channel(true).1, w.clone()));
            let diagnostics = diagnostics(&w, &install, this_build().unwrap()).await.unwrap();
            let book = Arc::new(Registry::new(parts.toolsets.clone(), parts.scarves.clone()).unwrap());
            let templates = Arc::new(Templates::new(state.clone()));
            let captures = Arc::new(Captures::new(w.clock.clone(), w.timers.clone(), w.ids.clone()));
            let boards = boards_on(&state, &records, &templates, &book, &captures);
            let desk = Arc::new(Desk::new(records.clone(), w.clone(), install.data_dir.join("given")));
            let home = parts.scarves.iter().map(|scarf| scarf.id.clone()).collect();
            let gardens = Gardens::open(state.clone(), records.clone(), book.clone(), home, catalog::errands(), parts.roles.clone()).await.map(Arc::new);
            look_upward(&settings, &gardens);
            let comments = Arc::new(Comments::new(state.clone(), boards.clone(), mail.clone(), w.ids.clone()));
            let verbs = ComposedVerbs {
                judging: None,
                joined: Arc::new(lookup::Joined::new(w.clone(), state.clone(), records.clone(), watch::channel(BTreeMap::new()).1)),
                sessions: sessions.clone(),
                mail,
                diagnostics,
                asks,
                monitors,
                boards,
                templates,
                comments,
                gardens,
                tendies: Arc::new(OnceLock::new()),
                machines,
                here: parts.machine.clone(),
                links: watch::channel(BTreeMap::new()).1,
                desk: desk.clone(),
                board_images: board_images(&install),
                workflows: Arc::new(OnceLock::new()),
                runtime: Arc::new(OnceLock::new()),
                w,
            };
            Composed { _dir: dir, fake, parts, state, records, sessions, settings, desk, captures, verbs }
        }

        fn caller(&self, who: Hand) -> Caller {
            Caller { who, scarf: ScarfId::from_static("builder"), garden: self.parts.garden.clone() }
        }

        async fn spawn(&self, name: &str) -> SessionId {
            SessionId::parse(self.sessions.spawn(self.input(name)).await.unwrap().id).unwrap()
        }

        async fn spawn_wearing(&self, name: &str, scarf: ScarfId) -> SessionId {
            let input = tend_wire::r#gen::types::SessionsSpawnInput { station_id: scarf.to_string(), ..self.input(name) };
            SessionId::parse(self.sessions.spawn(input).await.unwrap().id).unwrap()
        }

        fn input(&self, name: &str) -> tend_wire::r#gen::types::SessionsSpawnInput {
            let conversation = tend_wire::r#gen::types::SessionsSpawnInputConversation {
                prompt: None,
                program: Some("claude-code".to_owned()),
                cwd: None,
                env: None,
                skills: None,
                model: None,
                thinking_level: None,
                seat: None,
                account: None,
                keep_alive: true,
            };
            tend_wire::r#gen::types::SessionsSpawnInput {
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
            }
        }

        fn ask(&self, id: &str, from: &SessionId) -> tend_sdk::Ask {
            let now = tend_world::Clock::wall(&self.fake.clock);
            let option = |label: &str| tend_sdk::wire::AskOption { label: label.to_owned(), consequence: "nothing else".to_owned(), lean: false, whole: None };
            tend_sdk::Ask {
                id: tend_sdk::AskId::parse(id).unwrap(),
                from: tend_sdk::Asker::Session(from.clone()),
                context: "choosing when refunds go out".to_owned(),
                questions: vec![tend_sdk::wire::Question {
                    question: "Should refunds go out nightly?".to_owned(),
                    options: vec![option("Nightly"), option("Hourly")],
                }],
                wait: tend_sdk::wire::Wait::Blocks,
                raised_at: now,
                answer_by: now.checked_add(std::time::Duration::from_secs(3600)).unwrap(),
                field: Default::default(),
            }
        }
    }

    fn refused_as(answer: &Answer) -> Option<&RefusalKind> {
        match answer {
            Answer::Refused(refusal) => Some(&refusal.kind),
            Answer::Done(_) | Answer::Queued(_) => None,
        }
    }

    fn handed(answer: &Answer) -> (String, String) {
        let Answer::Done(done) = answer else { panic!("the hand-off was not done: {answer:?}") };
        let field = |name: &str| done.fields().get(name).and_then(Value::as_str).unwrap_or_default().to_owned();
        (field("reached"), field("how"))
    }

    // traces: D20 keep "A garden picks its own scarves"
    #[tokio::test]
    async fn a_tendy_in_a_reviewers_garden_starts_only_a_reviewer_and_at_home_any_scarf() {
        let r2 = Composed::new().await;
        let reviewers = GardenId::parse("reviewers").unwrap();
        let new = tend_gardens::NewGarden {
            name: "Reviewers".to_owned(),
            goal: "PRs get read".to_owned(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("reviewer")],
            roles: BTreeMap::new(),
        };
        assert!(matches!(r2.verbs.gardens.as_ref().unwrap().create(new).await, Answer::Done(_)));
        let at_home = r2.caller(Hand::Tendy(tend_sdk::TendyId::parse("t-plan").unwrap()));
        let in_reviewers = Caller { garden: reviewers, ..at_home.clone() };
        let start = |caller: &Caller, scarf: &'static str| Verb::Start {
            garden: caller.starts_in(),
            scarf: ScarfId::from_static(scarf),
            brief: tend_sdk::Brief::new("read it"),
            once: None,
        };

        for scarf in ["scout", "builder"] {
            let refused = r2.verbs.act(&in_reviewers, start(&in_reviewers, scarf)).await;
            let Answer::Refused(refusal) = refused else { panic!("{refused:?}") };
            assert!(refusal.why.ends_with("it picks reviewer"), "{}", refusal.why);
        }
        assert!(matches!(r2.verbs.act(&in_reviewers, start(&in_reviewers, "reviewer")).await, Answer::Done(_)));
        assert!(matches!(r2.verbs.act(&at_home, start(&at_home, "builder")).await, Answer::Done(_)));
    }

    // traces: D20 keep "A session starts a helper only in a scarf its own scarf lists"
    #[tokio::test]
    async fn a_session_starts_a_helper_in_its_own_garden_and_only_in_a_scarf_its_scarf_lists() {
        let r2 = Composed::new().await;
        let builder = r2.spawn("builder").await;
        let caller = r2.caller(Hand::Session(builder.clone()));
        let start = |scarf: &'static str| Verb::Start {
            garden: GardenId::of_session(&builder),
            scarf: ScarfId::from_static(scarf),
            brief: tend_sdk::Brief::new("read it"),
            once: None,
        };

        let refused = r2.verbs.act(&caller, start("reviewer")).await;
        let Answer::Refused(refusal) = refused else { panic!("{refused:?}") };
        assert!(refusal.why.contains("helpers may not wear reviewer"), "{}", refusal.why);

        let started = r2.verbs.act(&caller, start("builder")).await;
        let Answer::Done(done) = &started else { panic!("{started:?}") };
        let helper = SessionId::parse(done.fields()["started"].as_str().unwrap()).unwrap();
        let roster = r2.records.watch().borrow().clone();
        let entry = roster.get(&helper).unwrap();
        assert_eq!(entry.garden, GardenId::of_session(&builder), "the helper stands in its planter's own garden");
        assert_eq!(entry.parent.as_ref(), Some(&builder));
    }

    // traces: T17 keep "Home's Tendy reads the work of every garden"
    #[tokio::test]
    async fn no_agent_or_code_tendy_starts_a_session_wearing_homes_scarf_and_the_person_may() {
        let r2 = Composed::new().await;
        let builder = r2.spawn("builder").await;
        let start = |caller: &Caller, once: Option<String>| Verb::Start {
            garden: caller.starts_in(),
            scarf: next::HOME_SCARF,
            brief: tend_sdk::Brief::new("read every garden"),
            once,
        };
        let agent = r2.caller(Hand::Session(builder));
        let tendy = r2.caller(Hand::Tendy(tend_sdk::TendyId::parse("t-plan").unwrap()));
        let person = r2.caller(Hand::Person);

        for (caller, once) in [(&agent, None), (&agent, Some("run-1/home".to_owned())), (&tendy, None)] {
            let refused = r2.verbs.act(caller, start(caller, once)).await;
            assert_eq!(refused_as(&refused), Some(&RefusalKind::Denied), "{refused:?}");
        }
        let started = r2.verbs.act(&person, start(&person, None)).await;
        assert!(matches!(started, Answer::Done(_)), "the person may start a second Home Tendy: {started:?}");
    }

    // traces: D20 keep "A workflow's step may wear any scarf the garden its runner stands in provides"
    #[tokio::test]
    async fn a_workflows_step_wears_any_scarf_its_runners_garden_picks_and_stands_as_the_runners_helper() {
        let r2 = Composed::new().await;
        let new = tend_gardens::NewGarden {
            name: "Billing".to_owned(),
            goal: String::new(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("builder"), ScarfId::from_static("reviewer")],
            roles: BTreeMap::new(),
        };
        assert!(matches!(r2.verbs.gardens.as_ref().unwrap().create(new).await, Answer::Done(_)));
        let runner = spawn_in(&r2, "billing", "runner").await;
        let caller = Caller { garden: GardenId::from_static("billing"), ..r2.caller(Hand::Session(runner.clone())) };
        let step = |scarf: &'static str, key: &str| Verb::Start {
            garden: GardenId::of_session(&runner),
            scarf: ScarfId::from_static(scarf),
            brief: tend_sdk::Brief::new("read it"),
            once: Some(format!("run-1/{key}")),
        };

        let read = r2.verbs.act(&caller, step("reviewer", "read")).await;
        let scouted = r2.verbs.act(&caller, step("scout", "scout")).await;

        let Answer::Done(done) = &read else { panic!("a step wears what billing picks: {read:?}") };
        let helper = SessionId::parse(done.fields()["started"].as_str().unwrap()).unwrap();
        let roster = r2.records.watch().borrow().clone();
        let entry = roster.get(&helper).unwrap();
        assert_eq!((&entry.garden, entry.parent.as_ref()), (&GardenId::of_session(&runner), Some(&runner)), "the step is the runner's helper");
        let Answer::Refused(refusal) = scouted else { panic!("a step wears only what billing picks: {scouted:?}") };
        assert!(refusal.why.contains("billing does not pick scout"), "{}", refusal.why);
    }

    // traces: D20 keep "A garden's own work stands in that garden, whoever starts it"
    #[tokio::test]
    async fn a_session_starts_a_gardens_own_work_in_its_garden_or_one_above_and_nowhere_else() {
        let r2 = Composed::new().await;
        let new = tend_gardens::NewGarden {
            name: "Billing".to_owned(),
            goal: String::new(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("builder")],
            roles: BTreeMap::new(),
        };
        assert!(matches!(r2.verbs.gardens.as_ref().unwrap().create(new).await, Answer::Done(_)));
        let tendy = r2.spawn("tendy").await;
        let caller = r2.caller(Hand::Session(tendy));
        let start = |garden: GardenId| Verb::Start { garden, scarf: ScarfId::from_static("builder"), brief: tend_sdk::Brief::new("read it"), once: None };

        let started = r2.verbs.act(&caller, start(caller.garden.clone())).await;
        let Answer::Done(done) = &started else { panic!("{started:?}") };
        let step = SessionId::parse(done.fields()["started"].as_str().unwrap()).unwrap();
        assert_eq!(r2.records.watch().borrow().get(&step).unwrap().garden, caller.garden, "the garden's work stands in the garden");

        let elsewhere = r2.verbs.act(&caller, start(GardenId::from_static("billing"))).await;
        let Answer::Refused(refusal) = elsewhere else { panic!("{elsewhere:?}") };
        assert_eq!(refusal.kind, RefusalKind::Denied, "{}", refusal.why);
    }

    // traces: D20 keep "A garden's own work stands in that garden, whoever starts it"
    #[tokio::test]
    async fn a_helper_starts_nothing_in_home_but_its_planters_garden_and_its_own() {
        let r2 = Composed::new().await;
        let new = tend_gardens::NewGarden {
            name: "Billing".to_owned(),
            goal: String::new(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("builder")],
            roles: BTreeMap::new(),
        };
        assert!(matches!(r2.verbs.gardens.as_ref().unwrap().create(new).await, Answer::Done(_)));
        let billing = GardenId::from_static("billing");
        let at_home = r2.spawn("at-home").await;
        let in_billing = SessionId::parse(r2.sessions.spawn_in(billing.clone(), r2.input("in-billing")).await.unwrap().id).unwrap();
        let start = |garden: GardenId| Verb::Start { garden, scarf: ScarfId::from_static("builder"), brief: tend_sdk::Brief::new("read it"), once: None };
        let mut helpers = Vec::new();
        for (planter, stands) in [(&at_home, tend_sdk::wire::HOME), (&in_billing, billing.clone())] {
            let planting = Caller { who: Hand::Session(planter.clone()), scarf: ScarfId::from_static("builder"), garden: stands };
            let started = r2.verbs.act(&planting, start(GardenId::of_session(planter))).await;
            let Answer::Done(done) = &started else { panic!("{started:?}") };
            let helper = SessionId::parse(done.fields()["started"].as_str().unwrap()).unwrap();
            helpers.push(Caller { who: Hand::Session(helper), scarf: ScarfId::from_static("builder"), garden: GardenId::of_session(planter) });
        }

        for helper in &helpers {
            let refused = r2.verbs.act(helper, start(tend_sdk::wire::HOME)).await;
            let Answer::Refused(refusal) = refused else { panic!("{:?}: {refused:?}", helper.who) };
            assert_eq!(refusal.kind, RefusalKind::Denied, "{:?} reached Home's every scarf: {}", helper.who, refusal.why);
        }
        let worked = r2.verbs.act(&helpers[1], start(billing.clone())).await;
        assert!(matches!(worked, Answer::Done(_)), "a helper starts the garden's work in the garden its planter works in: {worked:?}");
    }

    // traces: D20 keep "A garden's own work stands in that garden, whoever starts it"
    #[tokio::test]
    async fn a_gardens_plan_starts_its_steps_in_its_own_garden_and_never_in_home() {
        let r2 = Composed::new().await;
        let new = tend_gardens::NewGarden {
            name: "Billing".to_owned(),
            goal: String::new(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("builder"), ScarfId::from_static("plan")],
            roles: BTreeMap::new(),
        };
        assert!(matches!(r2.verbs.gardens.as_ref().unwrap().create(new).await, Answer::Done(_)));
        let billing = GardenId::from_static("billing");
        let plan = Caller { who: Hand::Tendy(tend_sdk::TendyId::parse("t-plan").unwrap()), scarf: ScarfId::from_static("plan"), garden: billing.clone() };
        let start = |garden: GardenId| Verb::Start { garden, scarf: ScarfId::from_static("builder"), brief: tend_sdk::Brief::new("build it"), once: None };

        let step = r2.verbs.act(&plan, start(billing.clone())).await;
        assert!(matches!(step, Answer::Done(_)), "{step:?}");
        let refused = r2.verbs.act(&plan, start(tend_sdk::wire::HOME)).await;
        assert!(matches!(&refused, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "{refused:?}");
    }

    #[tokio::test]
    async fn the_judging_scarf_starts_its_reviewer_only_where_the_judged_calls_own_starts_stand() {
        let mut r2 = Composed::new().await;
        r2.verbs.judging = Some(ScarfId::from_static("builder"));
        let planter = r2.spawn("judged").await;
        let gate = Caller { who: Hand::Tend, scarf: ScarfId::from_static("builder"), garden: GardenId::of_session(&planter) };
        let start = |garden: GardenId| Verb::Start { garden, scarf: ScarfId::from_static("builder"), brief: tend_sdk::Brief::new("judge it"), once: None };

        let refused = r2.verbs.act(&gate, start(tend_sdk::wire::HOME)).await;
        assert!(matches!(&refused, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "{refused:?}");
        let reviewer = r2.verbs.act(&gate, start(gate.starts_in())).await;
        assert!(matches!(reviewer, Answer::Done(_)), "{reviewer:?}");
    }

    /// A far end whose board moves once, listing sessions called `names`, after `failing` reads refused.
    #[derive(Default)]
    struct Lister {
        names: Vec<String>,
        failing: Mutex<u32>,
    }

    impl tend_link::Served for Lister {
        fn call(&self, _by: Hand, r: tend_link::Request) -> tend_link::BoxFuture<'static, Result<serde_json::Value, String>> {
            if r.procedure == next::GardensList::NAME {
                return futures::future::ready(Ok(serde_json::json!([]))).boxed();
            }
            assert_eq!(r.procedure, lookup::ROSTER);
            let mut failing = self.failing.lock().unwrap();
            if *failing > 0 {
                *failing -= 1;
                return futures::future::ready(Err("not now".to_owned())).boxed();
            }
            let at = self.names.iter().enumerate();
            let listed = at.map(|(n, name)| {
                serde_json::json!({ "id": format!("s-far-{n}"), "callsign": name, "scarf": "builder", "garden": "home", "worktree": null, "state": WorkState::Idle, "parent": null })
            });
            futures::future::ready(Ok(serde_json::Value::Array(listed.collect()))).boxed()
        }

        fn frames(&self, _from: tend_link::Revision) -> BoxStream<'static, tend_link::Frame> {
            let moved = tend_link::Frame { revision: tend_link::Revision(1), body: serde_json::json!([]) };
            futures::stream::once(futures::future::ready(moved)).chain(futures::stream::pending()).boxed()
        }
    }

    async fn settled() {
        for _ in 0..500 {
            tokio::task::yield_now().await;
        }
    }

    /// `Joined` over `r2`'s sessions, following a link to each of `far`.
    async fn joined(r2: &Composed, far: Vec<(&str, Lister)>) -> Arc<lookup::Joined> {
        let pipe = tend_link::FakePipe::default();
        let mut links = BTreeMap::new();
        for (name, lister) in far {
            let machine = MachineId::parse(name).unwrap();
            tokio::spawn(tend_link::serve(pipe.serve(&machine), MachineId::parse("home").unwrap(), Arc::new(lister)));
            links.insert(machine.clone(), Arc::new(tend_link::Link::start(machine, Arc::new(pipe.clone()), r2.fake.world.clone())));
        }
        let (kept, links) = watch::channel(links);
        std::mem::forget(kept);
        let joined = Arc::new(lookup::Joined::new(r2.fake.world.clone(), r2.state.clone(), r2.records.clone(), links));
        let following = joined.clone();
        tokio::spawn(async move { following.follow().await });
        settled().await;
        joined
    }

    // traces: D16 keep "A name two machines claim is refused naming both"
    #[tokio::test]
    async fn a_name_two_far_machines_claim_is_refused_naming_both_and_a_name_one_claims_is_found() {
        let r2 = Composed::new().await;
        let names = |names: &[&str]| Lister { names: names.iter().map(|name| (*name).to_owned()).collect(), ..Lister::default() };
        let joined = joined(&r2, vec![("devbox", names(&["far-only", "twice"])), ("lab", names(&["twice"]))]).await;
        let twice = SessionRef::new("twice");

        assert_eq!(joined.find(&SessionRef::new("far-only")).map(|entry| entry.host.to_string()).as_deref(), Some("devbox"));
        assert!(joined.find(&twice).is_none(), "find took the first of two claims");
        assert_eq!(joined.ambiguous(&twice).as_deref(), Some("twice names a session on each of devbox and lab: say which by its id"));
    }

    // traces: D16 keep "A name two machines claim is refused naming both"
    #[tokio::test]
    async fn a_far_machine_claiming_a_name_used_here_refuses_the_verb_rather_than_taking_the_local_match() {
        let r2 = Composed::new().await;
        let id = r2.spawn("here").await;
        let callsign = r2.records.find(&SessionRef::from(&id)).unwrap().callsign;
        let joined = joined(&r2, vec![("devbox", Lister { names: vec![callsign.clone()], ..Lister::default() })]).await;
        let input = tend_wire::r#gen::types::SessionsTranscriptInput { id: callsign.clone(), read: None, cursor: None, content_id: None, offset: None };

        let refused = lookup::on_host::<wire::Transcript, _>(&joined, &Hand::Person, &callsign, input, |_| async { panic!("it ran here") }).await;

        assert!(joined.find(&SessionRef::new(callsign.as_str())).is_none(), "find took the local match");
        assert_eq!(joined.find(&SessionRef::from(&id)).map(|entry| entry.id), Some(id), "its id still names it");
        let refusal = refused.err().unwrap();
        assert!(refusal.why.contains("on each of"), "{}", refusal.why);
    }

    // traces: D16 keep "A name two machines claim is refused naming both"
    #[tokio::test]
    async fn a_far_row_claiming_a_sessions_id_here_does_not_take_or_block_it() {
        let r2 = Composed::new().await;
        let id = r2.spawn("here").await;
        let joined = joined(&r2, vec![("devbox", Lister { names: vec![id.to_string()], ..Lister::default() })]).await;
        let r = SessionRef::from(&id);

        assert!(joined.ambiguous(&r).is_none());
        assert_eq!(joined.find(&r).map(|entry| entry.host), Some(r2.parts.machine.clone()));
    }

    #[tokio::test]
    async fn a_machine_linked_after_the_follower_started_with_none_is_followed() {
        let r2 = Composed::new().await;
        let (links_to, links) = watch::channel(BTreeMap::new());
        let joined = Arc::new(lookup::Joined::new(r2.fake.world.clone(), r2.state.clone(), r2.records.clone(), links));
        let following = joined.clone();
        tokio::spawn(async move { following.follow().await });
        settled().await;

        let (pipe, machine) = (tend_link::FakePipe::default(), MachineId::parse("devbox").unwrap());
        let lister = Lister { names: vec!["late-comer".to_owned()], ..Lister::default() };
        tokio::spawn(tend_link::serve(pipe.serve(&machine), MachineId::parse("home").unwrap(), Arc::new(lister)));
        links_to.send_replace(BTreeMap::from([(machine.clone(), Arc::new(tend_link::Link::start(machine, Arc::new(pipe), r2.fake.world.clone())))]));
        settled().await;

        assert!(joined.find(&SessionRef::new("late-comer")).is_some(), "the follower stopped when it had no machine to follow");
    }

    #[tokio::test]
    async fn a_board_frame_whose_roster_read_failed_is_read_again_without_a_new_frame() {
        let r2 = Composed::new().await;
        let joined = joined(&r2, vec![("devbox", Lister { names: vec!["late".to_owned()], failing: Mutex::new(1) })]).await;
        let before = joined.find(&SessionRef::new("late"));

        r2.fake.clock.advance(lookup::READ_AGAIN);
        settled().await;

        assert!(before.is_none());
        assert!(joined.find(&SessionRef::new("late")).is_some(), "the failed read was not tried again");
    }

    #[tokio::test]
    async fn a_hand_off_launches_the_holder_d20_starts_with_the_work_as_its_first_words_and_mails_the_holder_it_reaches() {
        let r2 = Composed::new().await;
        let sender = r2.spawn("sender").await;
        let (garden, role, builder) = (GardenId::parse("refunds").unwrap(), tend_sdk::RoleName::parse("reviewer").unwrap(), ScarfId::from_static("builder"));
        let new = tend_gardens::NewGarden {
            name: "Refunds".to_owned(),
            goal: "refunds go out".to_owned(),
            end_condition: Some("refunds ship".to_owned()),
            scarves: vec![builder.clone()],
            roles: [(role.clone(), builder)].into(),
        };
        assert!(matches!(r2.verbs.gardens.as_ref().unwrap().create(new).await, Answer::Done(_)));
        let caller = r2.caller(Hand::Session(sender.clone()));
        let work = |text: &str| tend_sdk::Work { title: "refunds".to_owned(), brief: tend_sdk::Brief::new(text), report: None };

        let first = r2.verbs.act(&caller, Verb::HandOff { garden: garden.clone(), to: role.clone(), work: work("read the refund webhook") }).await;
        let (holder, how) = handed(&first);
        let holder = SessionId::parse(holder).unwrap();
        let second = r2.verbs.act(&caller, Verb::HandOff { garden, to: role, work: work("and its retries") }).await;

        assert_eq!(how, "started", "{first:?}");
        assert!(r2.sessions.caller(&holder).is_some(), "the holder D20 started was not launched");
        assert_eq!(handed(&second), (holder.to_string(), "reached".to_owned()), "the second hand-off did not reach the holder");
    }

    // traces: D11 keep "A code Tendy ends a resting session it handed work to in its own garden"
    #[tokio::test]
    async fn a_code_tendy_ends_the_resting_holder_it_handed_work_to_in_its_own_garden_and_no_other_hand_may() {
        let r2 = Composed::new().await;
        let (garden, role, builder) = (GardenId::parse("refunds").unwrap(), tend_sdk::RoleName::parse("mender").unwrap(), ScarfId::from_static("builder"));
        let new = tend_gardens::NewGarden {
            name: "Refunds".to_owned(),
            goal: "refunds go out".to_owned(),
            end_condition: None,
            scarves: vec![builder.clone()],
            roles: [(role.clone(), builder)].into(),
        };
        assert!(matches!(r2.verbs.gardens.as_ref().unwrap().create(new).await, Answer::Done(_)));
        let tendy = |id: &str, garden: &GardenId| Caller {
            who: Hand::Tendy(tend_sdk::TendyId::parse(id).unwrap()),
            scarf: ScarfId::from_static("lander"),
            garden: garden.clone(),
        };
        let (lander, from_home, pantry) = (tendy("t-lander", &garden), tendy("t-home", &tend_sdk::wire::HOME), tendy("t-pantry", &garden));
        let work = tend_sdk::Work { title: "o/r#7".to_owned(), brief: tend_sdk::Brief::new("mend o/r#7"), report: None };

        let (holder, _) = handed(&r2.verbs.act(&lander, Verb::HandOff { garden: garden.clone(), to: role.clone(), work: work.clone() }).await);
        assert!(matches!(r2.verbs.act(&from_home, Verb::HandOff { garden, to: role, work }).await, Answer::Done(_)));
        let holder = SessionId::parse(holder).unwrap();
        settled().await;
        assert_eq!(r2.records.get(&SessionRef::from(&holder)).unwrap().state, tend_sessions::SessionState::Resting);

        let end = || Verb::End { session: holder.clone(), why: "o/r#7 merged".to_owned() };
        for refused in [&pantry, &from_home] {
            assert_eq!(refused_as(&r2.verbs.act(refused, end()).await), Some(&RefusalKind::Denied), "{:?} handed it nothing in its own garden", refused.who);
        }
        assert!(matches!(r2.verbs.act(&lander, end()).await, Answer::Done(_)));
        assert_eq!(
            r2.records.get(&SessionRef::from(&holder)).unwrap().ending,
            Some(tend_sessions::EndReason::Cancelled { by: lander.who, why: "o/r#7 merged".to_owned() })
        );
    }

    // traces: D21 keep "the library lists what was saved, from which garden"
    #[tokio::test]
    async fn an_agent_saves_from_its_own_board_into_the_library_every_caller_reads_and_a_code_tendy_saves_nothing() {
        let r2 = Composed::new().await;
        let saver = r2.spawn("saver").await;
        let agent = r2.caller(Hand::Session(saver));
        let tendy = Caller { who: Hand::Tendy(tend_sdk::TendyId::parse("t-pantry").unwrap()), ..agent.clone() };
        let save = |name: &str| tend_sdk::LibraryCall::SaveComponent { region: RegionId::parse("chat").unwrap(), name: name.to_owned(), source: None };

        let saved = r2.verbs.act(&agent, Verb::Library(save("Talk"))).await;
        let code = r2.verbs.act(&tendy, Verb::Library(save("Rules"))).await;
        let listed = r2.verbs.act(&tendy, Verb::Library(tend_sdk::LibraryCall::List)).await;

        assert!(matches!(saved, Answer::Done(_)), "{saved:?}");
        assert_eq!(refused_as(&code), Some(&RefusalKind::Denied), "{code:?}");
        let Answer::Done(listed) = listed else { panic!("{listed:?}") };
        let components = &listed.fields()["components"];
        assert_eq!(components.as_array().map(Vec::len), Some(1), "{components}");
        assert_eq!(components[0]["id"], "talk");
        assert_eq!(components[0]["from"], r2.parts.garden.as_str());
        assert_eq!(listed.fields()["templates"], serde_json::json!([]), "nothing Tend ships is in the library");
        assert_eq!(listed.fields()["tendies"], serde_json::json!([]), "no code Tendy stands in this garden");
    }

    // traces: D21 keep "A Tendy places a saved component on a region of its own board"
    #[tokio::test]
    async fn an_agent_places_a_saved_component_on_its_own_board_and_a_code_tendy_places_nothing() {
        let r2 = Composed::new().await;
        let saver = r2.spawn("saver").await;
        let agent = r2.caller(Hand::Session(saver.clone()));
        let tendy = Caller { who: Hand::Tendy(tend_sdk::TendyId::parse("t-pantry").unwrap()), ..agent.clone() };
        let saving = tend_sdk::LibraryCall::SaveComponent { region: RegionId::parse("helpers").unwrap(), name: "Helpers".to_owned(), source: None };
        assert!(matches!(r2.verbs.act(&agent, Verb::Library(saving)).await, Answer::Done(_)));
        let place = || {
            Verb::Library(tend_sdk::LibraryCall::Place {
                region: RegionId::parse("card").unwrap(),
                component: tend_sdk::ComponentId::parse("helpers").unwrap(),
            })
        };

        let code = r2.verbs.act(&tendy, place()).await;
        let placed = r2.verbs.act(&agent, place()).await;

        assert_eq!(refused_as(&code), Some(&RefusalKind::Denied), "{code:?}");
        assert!(matches!(placed, Answer::Done(_)), "{placed:?}");
        let drawn = reads::drawn(&r2.verbs.boards, &next::Subject::Agent(saver));
        assert!(
            matches!(drawn.get(&RegionId::parse("card").unwrap()), Some(next::View::Placed(placed)) if placed.source == next::Source::Helpers),
            "{drawn:?}"
        );
    }

    // traces: D21 keep "A code Tendy draws on its own board"
    #[tokio::test]
    async fn a_code_tendys_draw_fills_its_own_board_through_the_verb_and_its_page_is_refused() {
        let r2 = Composed::new().await;
        let t = tend_sdk::TendyId::parse("t-pantry").unwrap();
        let caller = Caller { who: Hand::Tendy(t.clone()), scarf: ScarfId::from_static("pantry"), garden: r2.parts.garden.clone() };
        let press = next::View::Press(tend_wire::next::Press {
            label: "Reclaim".to_owned(),
            action: "reclaim".parse().unwrap(),
            input: serde_json::Value::Null,
            glyph: None,
        });

        let drawn = r2.verbs.act(&caller, Verb::Draw { region: RegionId::parse("buttons").unwrap(), view: press.clone() }).await;
        let body = tend_wire::next::PageBody::Markdown("words".to_owned());
        let page = r2.verbs.act(&caller, Verb::Page { region: RegionId::parse("buttons").unwrap(), page: "p".parse().unwrap(), body }).await;

        assert!(matches!(drawn, Answer::Done(_)), "{drawn:?}");
        assert_eq!(refused_as(&page), Some(&RefusalKind::Invalid), "{page:?}");
        let shown = r2.verbs.boards.tendy_fills(&t);
        assert_eq!(shown.into_iter().collect::<Vec<_>>(), [(RegionId::parse("buttons").unwrap(), press)]);
    }

    #[tokio::test]
    async fn a_stations_memory_ask_and_settle_reach_d16s_floor() {
        let r2 = Composed::new().await;
        let pantry = r2.caller(Hand::Tendy(tend_sdk::TendyId::parse("pantry").unwrap()));
        let call = |call| r2.verbs.act(&pantry, Verb::Memory(call));

        let asked = call(tend_sdk::MemoryCall::Ask { key: "db:7".to_owned(), bytes: 512 << 20 }).await;
        let settled = call(tend_sdk::MemoryCall::Settle { key: "db:7".to_owned() }).await;

        let Answer::Done(asked) = asked else { panic!("{asked:?}") };
        assert_eq!(asked.fields()["admitted"], Value::Bool(true), "a machine whose memory cannot be read admits every start: {asked:?}");
        assert!(matches!(settled, Answer::Done(_)), "{settled:?}");
    }

    #[tokio::test]
    async fn a_tool_or_rule_mailing_an_address_no_session_holds_hears_d26_refuse_it_as_unknown() {
        let r2 = Composed::new().await;
        let caller = r2.caller(Hand::Session(SessionId::parse("sender").unwrap()));

        let mailed = r2.verbs.act(&caller, Verb::Mail { to: SessionId::parse("nobody").unwrap(), body: "the webhook is ready".to_owned() }).await;

        assert!(matches!(refused_as(&mailed), Some(RefusalKind::Unknown { .. })), "a mail reached no mail owner: {mailed:?}");
    }

    #[tokio::test]
    async fn an_ask_a_tool_or_rule_raises_reaches_d27_waits_on_the_person_and_only_its_asker_withdraws_it() {
        let r2 = Composed::new().await;
        let asker = r2.spawn("asker").await;
        let ask = r2.ask("ask-refunds", &asker);
        let (mine, other) = (r2.caller(Hand::Session(asker.clone())), r2.caller(Hand::Session(SessionId::parse("bystander").unwrap())));

        let raised = r2.verbs.act(&mine, Verb::Ask(ask.clone())).await;
        let open: Vec<_> = r2.verbs.asks.here().into_iter().map(|open| (open.id, open.from)).collect();
        let id = open[0].0.clone();
        let theirs = r2.verbs.act(&other, Verb::Withdraw { ask: id.clone(), why: "not needed".to_owned() }).await;
        let withdrawn = r2.verbs.act(&mine, Verb::Withdraw { ask: id.clone(), why: "the person said nightly in chat".to_owned() }).await;

        assert!(
            matches!(&raised, Answer::Queued(Condition { on: Waits::Ask(minted), .. }) if *minted == id),
            "an ask raised does not wait on the person, naming its id: {raised:?}"
        );
        assert_eq!(open, vec![(id.clone(), tend_sdk::Asker::Session(asker.clone()))], "D27 does not hold the raised ask as its caller's");
        assert_eq!(refused_as(&theirs), Some(&RefusalKind::Denied), "another hand withdrew the ask: {theirs:?}");
        assert!(matches!(withdrawn, Answer::Done(_)), "its asker could not withdraw it: {withdrawn:?}");
        assert!(r2.verbs.asks.here().is_empty(), "a withdrawn ask is still open");
    }

    // traces: D27 keep "another session closes a session's ask that went stale or was answered elsewhere"
    #[tokio::test]
    async fn another_session_closes_a_sessions_stale_ask_through_d27_and_a_code_tendy_closes_only_its_own() {
        let r2 = Composed::new().await;
        let asker = r2.spawn("asker").await;
        let closer = r2.spawn("closer").await;
        let (mine, theirs) = (r2.caller(Hand::Session(asker.clone())), r2.caller(Hand::Session(closer)));
        r2.verbs.act(&mine, Verb::Ask(r2.ask("ask-refunds", &asker))).await;
        let id = r2.verbs.asks.here()[0].id.clone();
        let tendy = r2.caller(Hand::Tendy(tend_sdk::TendyId::parse("pantry").unwrap()));
        let close = |why: &str| Verb::Close { ask: id.clone(), why: why.to_owned(), answered_elsewhere: Some("Nightly".to_owned()) };

        let by_tendy = r2.verbs.act(&tendy, close("stale")).await;
        let withdrawn = r2.verbs.act(&theirs, Verb::Withdraw { ask: id.clone(), why: "stale".to_owned() }).await;
        let closed = r2.verbs.act(&theirs, close("the person said nightly in chat")).await;

        assert_eq!(refused_as(&by_tendy), Some(&RefusalKind::Denied), "a code Tendy closed a session's ask: {by_tendy:?}");
        assert_eq!(refused_as(&withdrawn), Some(&RefusalKind::Denied), "withdraw stays the asker's own: {withdrawn:?}");
        assert!(matches!(closed, Answer::Done(_)), "another session could not close a stale ask: {closed:?}");
        assert!(r2.verbs.asks.here().is_empty(), "a closed ask is still open");
    }

    // traces: D27 keep "the daemon mints the ask's id, so no session raises a question in another's name or takes over an id already held"
    #[tokio::test]
    async fn an_ask_r2_raises_is_its_callers_under_an_id_the_daemon_mints_whatever_the_ask_names() {
        let r2 = Composed::new().await;
        let (asker, other) = (r2.spawn("asker").await, r2.spawn("other").await);
        let (mine, theirs) = (r2.caller(Hand::Session(asker.clone())), r2.caller(Hand::Session(other.clone())));
        r2.verbs.act(&mine, Verb::Ask(r2.ask("ask-refunds", &asker))).await;
        let held = r2.verbs.asks.here()[0].id.clone();

        r2.verbs.act(&theirs, Verb::Ask(tend_sdk::Ask { id: held.clone(), ..r2.ask("ask-refunds", &asker) })).await;

        let open: Vec<_> = r2.verbs.asks.here().into_iter().map(|open| (open.id, open.from)).collect();
        assert_ne!(held.as_str(), "ask-refunds", "the id the ask named was kept");
        assert_eq!(open.len(), 2, "{open:?}");
        assert_eq!(open.iter().find(|(id, _)| *id == held).map(|(_, from)| from.clone()), Some(tend_sdk::Asker::Session(asker)), "the held id was taken over");
        assert!(open.iter().any(|(id, from)| *id != held && *from == tend_sdk::Asker::Session(other.clone())), "the other's ask is not its own: {open:?}");
    }

    #[tokio::test]
    async fn the_persons_open_asks_list_each_under_its_session_here_and_an_answer_settles_it_at_once() {
        let r2 = Composed::new().await;
        let asker = r2.spawn("asker").await;
        r2.verbs.act(&r2.caller(Hand::Session(asker.clone())), Verb::Ask(r2.ask("ask-refunds", &asker))).await;
        let links: tend_link::Links = watch::channel(BTreeMap::new()).1;

        let open = asks::open(&r2.parts.machine, r2.verbs.asks.open().await, r2.records.as_ref());
        let listed: Vec<(&str, bool, &str, &str)> = open
            .hosts
            .iter()
            .flat_map(|host| {
                host.sessions.iter().flat_map(move |s| s.asks.iter().map(move |ask| (host.machine.as_str(), host.local, s.id.as_str(), ask.id.as_str())))
            })
            .collect();
        let id = listed.first().map(|(_, _, _, id)| (*id).to_owned()).unwrap();
        let input = |values: &[&str]| SessionsAnswerAskInput {
            id: asker.to_string(),
            ask: id.clone(),
            values: values.iter().map(|value| (*value).to_owned()).collect(),
            source: SessionsAnswerAskInputSource { kind: SessionsAnswerAskInputSourceKind::Widget, board: None, revision: None },
        };
        let unanswered = asks::answer(&r2.verbs.asks, &links, input(&[]), Hand::Person).await;
        let answered = asks::answer(&r2.verbs.asks, &links, input(&["Nightly"]), Hand::Person).await;

        assert_eq!(listed, vec![("mac", true, asker.as_str(), id.as_str())], "the open asks are not the one raised, under its session here");
        assert_eq!(unanswered.err().map(|refusal| refusal.kind), Some(RefusalKind::Invalid), "an answer with no value was taken");
        assert!(answered.is_ok(), "the person's answer was refused: {answered:?}");
        assert!(r2.verbs.asks.here().is_empty(), "an answered ask is still open");
    }

    #[tokio::test]
    async fn the_persons_answer_waits_out_its_undo_and_an_undo_in_time_opens_the_ask_again() {
        let r2 = Composed::new().await;
        let asker = r2.spawn("asker").await;
        r2.verbs.act(&r2.caller(Hand::Session(asker.clone())), Verb::Ask(r2.ask("ask-refunds", &asker))).await;
        let links: tend_link::Links = watch::channel(BTreeMap::new()).1;
        let ask = r2.verbs.asks.here()[0].id.clone();
        let input = SessionsAnswerAskInput {
            id: asker.to_string(),
            ask: ask.to_string(),
            values: vec!["Nightly".to_owned()],
            source: SessionsAnswerAskInputSource { kind: SessionsAnswerAskInputSourceKind::Widget, board: None, revision: None },
        };
        let undo = |by: Hand| asks::undo(&r2.verbs.asks, &links, tend_wire::next::UndoOf { ask: ask.clone() }, by);

        asks::answer(&r2.verbs.asks, &links, input.clone(), Hand::Person).await.unwrap();
        let answered = r2.verbs.asks.here().len();
        let by_asker = undo(Hand::Session(asker.clone())).await;
        let undone = undo(Hand::Person).await;
        let reopened = r2.verbs.asks.here().len();
        asks::answer(&r2.verbs.asks, &links, input, Hand::Person).await.unwrap();
        r2.fake.clock.advance(tend_asks::UNDO + std::time::Duration::from_secs(1));
        let late = undo(Hand::Person).await;

        assert_eq!(answered, 0, "an answered ask is still open");
        assert_eq!(by_asker.err().map(|refusal| refusal.kind), Some(RefusalKind::Denied), "a hand that did not answer took the answer back");
        assert!(undone.is_ok(), "an undo while it lasts was refused: {undone:?}");
        assert_eq!(reopened, 1, "an undone answer left its ask closed");
        assert_eq!(late.err().map(|refusal| refusal.kind), Some(RefusalKind::Gone), "an answer past its Undo was taken back");
    }

    #[tokio::test]
    async fn every_mail_d26_refuses_is_logged_in_d7_one_group_per_refusal_and_address_with_its_count() {
        let r2 = Composed::new().await;
        let sender = r2.caller(Hand::Session(r2.spawn("sender").await));
        let mail = |to: &str| Verb::Mail { to: SessionId::parse(to).unwrap(), body: "the webhook is ready".to_owned() };

        for to in ["nobody", "nobody", "noone"] {
            r2.verbs.act(&sender, mail(to)).await;
        }

        let groups: Vec<_> = r2.verbs.diagnostics.groups().into_iter().map(|group| (group.kind, group.subject, group.count)).collect();
        let unknown = tend_diagnostics::LogKind::Refused(tend_diagnostics::RefusedAs::Unknown);
        assert_eq!(groups, vec![(unknown, "nobody".to_owned(), 2), (unknown, "noone".to_owned(), 1)]);
    }

    #[tokio::test]
    async fn the_persons_delete_ends_a_session_so_mail_to_it_is_gone_and_a_second_delete_is_refused() {
        let r2 = Composed::new().await;
        let (sender, removed) = (r2.spawn("sender").await, r2.spawn("removed").await);
        let delete = || r2.sessions.delete(SessionsAbortInput { id: removed.to_string() });

        let deleted = delete().await;
        let mailed = r2.verbs.act(&r2.caller(Hand::Session(sender)), Verb::Mail { to: removed.clone(), body: "still there?".to_owned() }).await;
        let again = delete().await;

        assert!(deleted.is_ok(), "the person's delete was refused: {deleted:?}");
        assert!(r2.records.watch().borrow().get(&removed).is_none(), "a deleted session is still on the roster");
        assert_eq!(refused_as(&mailed), Some(&RefusalKind::Gone), "mail to a deleted session is not gone: {mailed:?}");
        assert!(again.is_err(), "a second delete was taken");
    }

    #[tokio::test]
    async fn a_sessions_draw_and_the_file_it_gives_are_held_in_its_record_and_its_end_frees_both() {
        let r2 = Composed::new().await;
        let (s, other) = (r2.spawn("drawer").await, r2.spawn("other").await);
        let made = PathBuf::from("/work/sheet.csv");
        r2.fake.files.write_atomic(&made, "hours,9\n".into()).await.unwrap();
        let note = |text: &str| tend_sdk::View::Prose(tend_sdk::wire::Prose { markdown: text.to_owned() });
        let draw = |region: &str| Verb::Draw { region: RegionId::parse(region).unwrap(), view: note("green") };

        let drawn = r2.verbs.act(&r2.caller(Hand::Session(s.clone())), draw("card")).await;
        let kept = r2.verbs.act(&r2.caller(Hand::Session(s.clone())), draw("nowhere")).await;
        let by_person = r2.verbs.act(&r2.caller(Hand::Person), draw("card")).await;
        let given = give(&r2.desk, &s, &made).await;
        let held = holdings(&r2.records, &s);
        r2.sessions.delete(SessionsAbortInput { id: s.to_string() }).await.unwrap();

        assert!(matches!(drawn, Answer::Done(_)), "{drawn:?}");
        assert_eq!(refused_as(&kept), Some(&RefusalKind::Invalid), "a region its template keeps was filled: {kept:?}");
        assert_eq!(refused_as(&by_person), Some(&RefusalKind::Denied), "the person drew on a session's board: {by_person:?}");
        assert_eq!(given.map(|receipt| receipt.name), Ok("sheet.csv".to_owned()));
        assert_eq!(held, Ok(Holdings { fills: 1, files: 1 }));
        assert_eq!(holdings(&r2.records, &s), Ok(Holdings { fills: 0, files: 0 }), "its end left a fill or a file held");
        assert_eq!(holdings(&r2.records, &other), Ok(Holdings { fills: 0, files: 0 }));
        assert_eq!(shown(&r2.records, s.as_str()).map_err(|refusal| refusal.kind), Err(RefusalKind::Gone), "an ended session is shown");
    }

    #[tokio::test]
    async fn the_person_starts_a_code_tendy_on_this_machine_over_the_wire_once_and_its_stop_keeps_it_listed_stopped() {
        let dir = folder();
        let fake = World::fake();
        let install = Install::under(dir.path());
        let daemon = compose(fake.world.clone(), install.clone(), parts(&fake.world, no_lanes())).await.unwrap();
        let app = String::from_utf8(fake.world.files.read(&app_credential(&install)).await.unwrap().to_vec()).unwrap();
        let person = tend_client::Client::for_app(install.socket.clone(), &app).unwrap();
        let start = |scarf: &'static str, machine: &str| next::TendyStart {
            scarf: ScarfId::from_static(scarf),
            garden: tend_gardens::HOME,
            machine: machine.to_owned(),
        };

        let started = person.call::<next::TendiesStart>(&start("pantry", "mac")).await.unwrap();
        let again = person.call::<next::TendiesStart>(&start("pantry", "mac")).await.unwrap();
        let elsewhere = person.call::<next::TendiesStart>(&start("pantry", "lab")).await.unwrap();
        let worn = person.call::<next::TendiesStart>(&start("builder", "mac")).await.unwrap();
        let Answer::Done(done) = &started else { panic!("no Tendy started: {started:?}") };
        let tendy = tend_sdk::TendyId::parse(done.fields()["tendy"].as_str().unwrap()).unwrap();
        let stopped = person.call::<next::TendiesStop>(&next::TendyOf { tendy: tendy.clone() }).await.unwrap();
        let listed = person.call::<next::TendiesList>(&tend_wire::r#gen::types::NoInput {}).await.unwrap();

        assert_eq!(again, started, "a second start of the same scarf started another Tendy");
        assert_eq!(refused_as(&elsewhere), Some(&RefusalKind::Unreachable), "a Tendy started on a machine this one does not link to: {elsewhere:?}");
        assert_eq!(refused_as(&worn), Some(&RefusalKind::Invalid), "a scarf agents wear started as a code Tendy: {worn:?}");
        assert!(matches!(stopped, Answer::Done(_)), "{stopped:?}");
        let in_home: Vec<&next::CodeTendy> = listed.iter().filter(|listed| listed.garden == tend_gardens::HOME).collect();
        assert!(matches!(in_home.as_slice(), [one] if one.id == tendy && matches!(one.state, next::TendyState::Stopped { .. })), "{listed:?}");
        drop(daemon);
    }

    #[tokio::test]
    async fn another_machine_starts_a_code_tendy_here_only_for_the_person() {
        let dir = folder();
        let fake = World::fake();
        let (pipe, mac) = (tend_link::FakePipe::default(), MachineId::parse("mac").unwrap());
        let lanes = pipe.serve(&mac);
        let daemon = compose(fake.world.clone(), Install::under(dir.path()), parts(&fake.world, Box::new(move || Ok(lanes)))).await.unwrap();
        let link = tend_link::Link::start(mac, Arc::new(pipe), fake.world.clone());
        let start = |by: Hand| {
            let input = serde_json::json!({ "scarf": "pantry", "garden": "home", "machine": "mac" });
            let link = &link;
            async move {
                serde_json::from_value::<Answer>(link.request(&by, tend_link::Request { procedure: next::TendiesStart::NAME.to_owned(), input }).await.unwrap())
                    .unwrap()
            }
        };

        let by_a_session = start(Hand::Session(SessionId::from_static("s-elsewhere"))).await;
        let by_the_person = start(Hand::Person).await;

        assert_eq!(refused_as(&by_a_session), Some(&RefusalKind::Denied), "a session's forwarded call started a Tendy: {by_a_session:?}");
        assert!(matches!(by_the_person, Answer::Done(_)), "{by_the_person:?}");
        drop(daemon);
    }

    #[tokio::test]
    async fn the_persons_desk_lists_reads_and_writes_a_sessions_worktree_and_only_that_session_reveals_on_it() {
        let r2 = Composed::new().await;
        let (s, other) = (r2.spawn("desk").await, r2.spawn("other").await);
        let at = PathBuf::from("/worktrees/desk");
        r2.fake.files.write_atomic(&at.join("notes/plan.md"), "ship refunds".into()).await.unwrap();
        let (remote, branch) = (Remote::parse("ssh://git.example/hours.git").unwrap(), tend_repo::Branch::parse("desk").unwrap());
        r2.records.hold(&s, Holding::Worktree(tend_worktrees::Worktree { owner: s.clone(), remote, branch, path: at })).await.unwrap();
        let reveal = |id: &SessionId| SessionsRevealInput {
            id: id.to_string(),
            file: Some("notes/plan.md".to_owned()),
            line: None,
            board: None,
            shape: None,
            element: None,
        };
        let reading = |path: &str| tend_wire::r#gen::types::SessionsFilesReadInput { id: s.to_string(), path: path.to_owned(), known: None };

        let written = reads::write(&r2.desk, next::FileWrite { session: s.clone(), path: "notes/todo.md".to_owned(), text: "test it".to_owned() }).await;
        let listed = reads::tree(&r2.desk, &r2.records, tend_wire::r#gen::types::SessionsFilesListInput { id: s.to_string(), path: "notes".to_owned() }).await;
        let read = reads::read(&r2.desk, &r2.records, reading("notes/todo.md")).await;
        let missing = reads::read(&r2.desk, &r2.records, reading("notes/gone.md")).await;
        let revealed = reads::reveal(&r2.desk, &s, reveal(&s)).await;
        let theirs = reads::reveal(&r2.desk, &other, reveal(&s)).await;

        assert!(written.is_ok(), "{written:?}");
        let Ok(tend_wire::r#gen::types::SessionFolderListing::Folder { entries, .. }) = listed else { panic!("the folder is not listed: {listed:?}") };
        assert_eq!(entries.iter().map(|entry| entry.name.as_str()).collect::<Vec<_>>(), ["plan.md", "todo.md"]);
        assert!(matches!(read, Ok(tend_wire::r#gen::types::SessionFileReading::Text { ref text, .. }) if text == "test it"), "{read:?}");
        assert!(matches!(missing, Ok(tend_wire::r#gen::types::SessionFileReading::Missing { .. })), "{missing:?}");
        assert_eq!(revealed, Ok(Empty {}));
        assert_eq!(r2.desk.reveals(&s).borrow().as_ref().map(tend_files::RelPath::as_str), Some("notes/plan.md"));
        assert_eq!(reads::revealed(&r2.desk, &s), Some("notes/plan.md".to_owned()), "the person's app reads what was revealed");
        assert_eq!(reads::revealed(&r2.desk, &other), None);
        assert_eq!(theirs.map_err(|refusal| refusal.kind), Err(RefusalKind::Denied), "another session revealed on this desk");
    }

    #[tokio::test]
    async fn a_stations_configure_writes_homes_choice_of_its_scarfs_setting_and_one_its_scarf_does_not_declare_is_refused() {
        let r2 = Composed::new().await;
        let input = |name: &str| StationsConfigureInput {
            name: "builder".to_owned(),
            values: BTreeMap::from([(name.to_owned(), Value::from("git@example.com:tend/refunds.git"))]),
        };

        let chosen = configure(&r2.settings, input("repository")).await;
        let stray = configure(&r2.settings, input("colour")).await;

        assert_eq!(chosen, Ok(Empty {}));
        let read = r2.settings.read::<Option<String>>(&r2.parts.garden, &SettingId::from_static("builder.repository"));
        assert_eq!(read, Ok(Some("git@example.com:tend/refunds.git".to_owned())));
        assert!(matches!(stray.map_err(|refusal| refusal.kind), Err(RefusalKind::Unknown { .. })), "a setting nothing declares was written");
    }

    #[tokio::test]
    async fn a_sessions_monitor_reaches_d23_is_listed_as_its_own_and_only_it_removes_it() {
        let r2 = Composed::new().await;
        let (owner, other) = (r2.spawn("owner").await, r2.spawn("other").await);
        let (mine, theirs) = (r2.caller(Hand::Session(owner.clone())), r2.caller(Hand::Session(other)));
        let spec = MonitorSpec {
            when: tend_sdk::When::Every(std::time::Duration::from_mins(5)),
            then: tend_sdk::Then::Wake { to: owner.clone(), body: "check the queue".to_owned() },
        };

        let added = r2.verbs.act(&mine, Verb::Monitor(spec.clone())).await;
        let listed = r2.verbs.monitors(&mine);
        let monitor = listed.first().map(|(id, _)| id.clone()).unwrap();
        let by_other = r2.verbs.act(&theirs, Verb::Unmonitor { monitor: monitor.clone() }).await;
        let removed = r2.verbs.act(&mine, Verb::Unmonitor { monitor: monitor.clone() }).await;

        assert!(
            matches!(&added, Answer::Done(done) if done.fields().get("monitor") == Some(&Value::from(monitor.as_str()))),
            "the add did not answer the monitor: {added:?}"
        );
        assert_eq!(listed, vec![(monitor.clone(), spec)], "the owner's monitors are not the one it added");
        assert!(r2.verbs.monitors(&theirs).is_empty(), "another session lists the owner's monitor");
        assert!(matches!(refused_as(&by_other), Some(RefusalKind::Denied)), "another session removed the owner's monitor: {by_other:?}");
        assert!(matches!(removed, Answer::Done(_)), "the owner could not remove its monitor: {removed:?}");
        assert!(r2.verbs.monitors(&mine).is_empty(), "a removed monitor is still listed");
    }

    fn board_of(session: &SessionId) -> Verb {
        Verb::Session(SessionCall::Board { session: session.into() })
    }

    fn page_of(session: &SessionId) -> Verb {
        Verb::Session(SessionCall::Transcript { session: session.into(), page: TranscriptPage::Recent })
    }

    /// A session spawned in `garden`.
    async fn spawn_in(r2: &Composed, garden: &str, name: &str) -> SessionId {
        SessionId::parse(r2.sessions.spawn_in(GardenId::parse(garden).unwrap(), r2.input(name)).await.unwrap().id).unwrap()
    }

    // traces: C5 keep "`Cx::session` is a session's alone"
    #[tokio::test]
    async fn a_session_reads_the_boards_and_conversations_of_those_in_its_garden_and_no_one_elses() {
        let r2 = Composed::new().await;
        let (mine, beside) = (spawn_in(&r2, "billing", "mine").await, spawn_in(&r2, "billing", "beside").await);
        let far = r2.spawn("far").await;
        let me = Caller { garden: GardenId::from_static("billing"), ..r2.caller(Hand::Session(mine.clone())) };

        let board = r2.verbs.act(&me, board_of(&beside)).await;
        let page = r2.verbs.act(&me, page_of(&beside)).await;
        let own = r2.verbs.act(&me, page_of(&mine)).await;
        let other_board = r2.verbs.act(&me, board_of(&far)).await;
        let other_page = r2.verbs.act(&me, page_of(&far)).await;
        let none = r2.verbs.act(&me, page_of(&SessionId::parse("ghost").unwrap())).await;

        assert!(matches!(&board, Answer::Done(done) if done.fields().contains_key("board")), "a peer's board was not read: {board:?}");
        assert!(matches!(&page, Answer::Done(done) if done.fields()["page"].get("items").is_some()), "a peer's conversation was not read: {page:?}");
        assert!(matches!(own, Answer::Done(_)), "its own conversation was not read: {own:?}");
        assert_eq!(refused_as(&other_board), Some(&RefusalKind::Denied), "another garden's board was read: {other_board:?}");
        assert_eq!(refused_as(&other_page), Some(&RefusalKind::Denied), "another garden's conversation was read: {other_page:?}");
        assert!(matches!(refused_as(&none), Some(RefusalKind::Unknown { .. })), "a session no one holds: {none:?}");
    }

    // traces: D21 keep "An agent reads a board as an image only as an app showing it draws it"
    #[tokio::test]
    async fn a_session_reads_a_peers_board_as_the_picture_the_app_showing_it_takes_and_one_no_app_shows_is_refused_in_words() {
        let r2 = Composed::new().await;
        let (mine, beside) = (spawn_in(&r2, "billing", "mine").await, spawn_in(&r2, "billing", "beside").await);
        let me = Caller { garden: GardenId::from_static("billing"), ..r2.caller(Hand::Session(mine.clone())) };
        let image = |of: &SessionId| Verb::Session(SessionCall::BoardImage { session: of.into() });

        let unshown = r2.verbs.act(&me, image(&beside)).await;
        let app = async {
            let ask = r2.captures.listen(&next::Subject::Agent(beside.clone())).await.expect("the app heard no ask");
            r2.captures.answer(&ask.ask, Ok(Png(b"\x89PNG pixels".to_vec()))).unwrap();
        };
        let read = async {
            tokio::task::yield_now().await;
            r2.verbs.act(&me, image(&beside)).await
        };
        let ((), shown) = futures::future::join(app, read).await;

        assert!(
            matches!(&unshown, Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why }) if why.contains("no Tend app shows this board now")),
            "a board no app shows was drawn: {unshown:?}"
        );
        let Answer::Done(done) = &shown else { panic!("the shown board was not drawn: {shown:?}") };
        let path = PathBuf::from(done.fields()["image"].as_str().unwrap());
        assert!(path.ends_with(format!("board-images/{beside}.png")), "{path:?}");
        assert_eq!(r2.verbs.w.files.read(&path).await.unwrap().as_ref(), b"\x89PNG pixels");
    }

    // traces: D13 keep "a session's own garden reads as the garden the session stands in"
    #[tokio::test]
    async fn a_helper_reads_its_planters_garden_settings_yolo_included_and_its_planter_reads_its_work() {
        let r2 = Composed::new().await;
        let new = tend_gardens::NewGarden {
            name: "Billing".to_owned(),
            goal: String::new(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("builder")],
            roles: BTreeMap::new(),
        };
        assert!(matches!(r2.verbs.gardens.as_ref().unwrap().create(new).await, Answer::Done(_)));
        let billing = GardenId::from_static("billing");
        let yolo = serde_json::json!(next::SafetySetting::Yolo);
        r2.settings.write(Scope::Garden(billing.clone()), &next::SAFETY, &[], yolo).await.into_done().unwrap();
        let planter = spawn_in(&r2, "billing", "planter").await;
        let me = Caller { garden: billing.clone(), ..r2.caller(Hand::Session(planter.clone())) };
        let start =
            Verb::Start { garden: GardenId::of_session(&planter), scarf: ScarfId::from_static("builder"), brief: tend_sdk::Brief::new("read it"), once: None };

        let started = r2.verbs.act(&me, start).await;

        let Answer::Done(done) = &started else { panic!("{started:?}") };
        let helper = SessionId::parse(done.fields()["started"].as_str().unwrap()).unwrap();
        let own = GardenId::of_session(&planter);
        assert_eq!(catalog::safety_of(&r2.settings, &own), next::SafetySetting::Yolo, "Yolo flows down to the planter's own garden");
        let read = r2.verbs.act(&me, page_of(&helper)).await;
        assert!(matches!(read, Answer::Done(_)), "the planter reads its helper's work: {read:?}");
    }

    // traces: T17 keep "Home's Tendy reads the work of every garden"
    #[tokio::test]
    async fn homes_tendy_reads_the_boards_and_conversations_of_every_garden_and_lists_them_as_its_peers() {
        let r2 = Composed::new().await;
        let home = r2.spawn_wearing("home", next::HOME_SCARF).await;
        let far = spawn_in(&r2, "billing", "far").await;
        let me = Caller { scarf: next::HOME_SCARF, ..r2.caller(Hand::Session(home.clone())) };

        let board = r2.verbs.act(&me, board_of(&far)).await;
        let page = r2.verbs.act(&me, page_of(&far)).await;
        let roster = r2.verbs.joined.local();

        assert!(matches!(&board, Answer::Done(done) if done.fields().contains_key("board")), "another garden's board was not read: {board:?}");
        assert!(matches!(&page, Answer::Done(done) if done.fields()["page"].get("items").is_some()), "{page:?}");
        assert_eq!(roster.peers(&home).iter().map(|peer| &peer.id).collect::<Vec<_>>(), [&far], "Home's peers are every garden's sessions");
        assert!(roster.peers(&far).is_empty(), "a session in billing has no peer in Home");
    }

    // traces: T17 keep "Home's Tendy reads the work of every garden"
    #[tokio::test]
    async fn a_builder_standing_in_home_reads_only_homes_work_not_every_gardens() {
        let r2 = Composed::new().await;
        let builder = r2.spawn("builder").await;
        let beside = r2.spawn("beside").await;
        let far = spawn_in(&r2, "billing", "far").await;
        let me = r2.caller(Hand::Session(builder.clone()));
        let gardens_read = Verb::Gardens(tend_sdk::GardensCall::Read { garden: GardenId::from_static("billing") });

        let board = r2.verbs.act(&me, board_of(&far)).await;
        let page = r2.verbs.act(&me, page_of(&far)).await;
        let garden = r2.verbs.act(&me, gardens_read).await;
        let home = r2.verbs.act(&me, board_of(&beside)).await;

        assert_eq!(refused_as(&board), Some(&RefusalKind::Denied), "{board:?}");
        assert_eq!(refused_as(&page), Some(&RefusalKind::Denied), "{page:?}");
        assert_eq!(refused_as(&garden), Some(&RefusalKind::Denied), "{garden:?}");
        assert!(matches!(home, Answer::Done(_)), "a session in Home reads Home's own work: {home:?}");
        let roster = r2.verbs.joined.local();
        assert_eq!(roster.peers(&builder).iter().map(|peer| &peer.id).collect::<Vec<_>>(), [&beside], "its peers are Home's alone");
    }

    // traces: D20 keep "Home's Tendy reads any garden as its board shows it"
    #[tokio::test]
    async fn homes_tendy_reads_a_garden_with_its_plan_notes_and_sessions_and_a_garden_reads_only_itself() {
        let r2 = Composed::new().await;
        let gardens = r2.verbs.gardens.as_ref().unwrap();
        let new = tend_gardens::NewGarden {
            name: "Billing".to_owned(),
            goal: "Invoices go out".to_owned(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("builder")],
            roles: BTreeMap::new(),
        };
        assert!(matches!(gardens.create(new).await, Answer::Done(_)));
        let worker = spawn_in(&r2, "billing", "worker").await;
        let home = Caller { scarf: next::HOME_SCARF, ..r2.caller(Hand::Session(r2.spawn_wearing("home", next::HOME_SCARF).await)) };
        let inside = Caller { garden: GardenId::from_static("billing"), ..r2.caller(Hand::Session(worker.clone())) };
        let read = |garden: &str| Verb::Gardens(tend_sdk::GardensCall::Read { garden: GardenId::parse(garden).unwrap() });

        let from_home = r2.verbs.act(&home, read("billing")).await;
        let own = r2.verbs.act(&inside, read("billing")).await;
        let above = r2.verbs.act(&inside, read("errands")).await;
        let none = r2.verbs.act(&home, read("billng")).await;

        let Answer::Done(done) = from_home else { panic!("Home could not read billing: {from_home:?}") };
        assert_eq!(done.fields()["garden"]["goal"], json!("Invoices go out"));
        assert_eq!(done.fields()["sessions"][0]["id"], json!(worker));
        assert!(matches!(own, Answer::Done(_)), "a garden reads itself: {own:?}");
        assert_eq!(refused_as(&above), Some(&RefusalKind::Denied), "{above:?}");
        assert!(matches!(refused_as(&none), Some(RefusalKind::Unknown { closest }) if closest.contains(&"billing".to_owned())), "{none:?}");
    }

    // traces: D21 keep "An agent reading a board hears who is looking at it"
    #[tokio::test]
    async fn an_agent_reading_a_board_hears_the_person_looking_until_the_look_lapses() {
        let r2 = Composed::new().await;
        let (mine, beside) = (r2.spawn("mine").await, r2.spawn("beside").await);
        let me = r2.caller(Hand::Session(mine.clone()));
        let looking = async || match r2.verbs.act(&me, board_of(&beside)).await {
            Answer::Done(done) => done.fields()["looking"].clone(),
            other => panic!("the board was not read: {other:?}"),
        };

        r2.verbs.boards.look(&tend_wire::next::Subject::Agent(beside.clone()), tend_boards::Viewer { hand: Hand::Person }, r2.fake.world.clock.wall());
        let open = looking().await;
        r2.fake.clock.advance(tend_boards::LOOKING_FOR);
        let lapsed = looking().await;

        assert_eq!(open, serde_json::json!(["the person"]));
        assert_eq!(lapsed, serde_json::json!([]), "a look not renewed has left");
    }

    // traces: T17 keep "A session files a report through `reports.file`"
    #[tokio::test]
    async fn a_session_files_a_report_that_the_person_reads_with_this_machines_reports() {
        let r2 = Composed::new().await;
        let mine = r2.spawn("mine").await;
        let me = r2.caller(Hand::Session(mine));
        let report = || SessionCall::Report {
            title: "Merge did nothing".to_owned(),
            tried: "Merge on #12".to_owned(),
            happened: "no answer".to_owned(),
            expected: "a merge".to_owned(),
            evidence: Vec::new(),
        };

        let first = r2.verbs.act(&me, Verb::Session(report())).await;
        let again = r2.verbs.act(&me, Verb::Session(report())).await;
        let kept = reads::own_reports(&r2.verbs.diagnostics, &r2.verbs.here);

        let Answer::Done(first) = first else { panic!("the report was not filed: {first:?}") };
        assert_eq!((first.fields()["filed"].as_u64(), first.fields()["joined"].as_u64()), (Some(1), Some(0)));
        assert!(matches!(again, Answer::Done(_)), "{again:?}");
        let tend_wire::next::MachineReports::Read { reports, .. } = kept else { panic!("this machine's reports were not read: {kept:?}") };
        assert_eq!(reports.iter().map(|report| report.title.as_str()).collect::<Vec<_>>().first(), Some(&"Merge did nothing"));
    }

    // traces: D5 keep "A session compacts itself once its running turn rests, with a note of what to keep"
    #[tokio::test]
    async fn a_session_that_compacts_itself_is_compacted_and_told_to_carry_on_from_its_note() {
        let r2 = Composed::new().await;
        let mine = r2.spawn("mine").await;
        let me = r2.caller(Hand::Session(mine.clone()));

        let asked = r2.verbs.act(&me, Verb::Session(SessionCall::Compact { keep: "the branch and what comes next".to_owned() })).await;
        tokio::task::yield_now().await;
        let page = r2.verbs.act(&me, Verb::Session(SessionCall::Transcript { session: (&mine).into(), page: TranscriptPage::Recent })).await;
        let tendy = r2
            .verbs
            .act(&r2.caller(Hand::Tendy(tend_sdk::TendyId::parse("upkeep").unwrap())), Verb::Session(SessionCall::Compact { keep: "x".to_owned() }))
            .await;

        assert!(matches!(asked, Answer::Done(_)), "{asked:?}");
        let Answer::Done(page) = page else { panic!("its page was not read: {page:?}") };
        let rows = page.fields()["page"].to_string();
        assert!(rows.contains("The conversation's context started over."), "{rows}");
        assert!(rows.contains("Tend compacted your conversation. Carry on from your note: the branch and what comes next"), "{rows}");
        assert_eq!(refused_as(&tendy), Some(&RefusalKind::Denied), "{tendy:?}");
    }

    #[tokio::test]
    async fn only_a_session_asks_for_itself() {
        let r2 = Composed::new().await;
        let beside = r2.spawn("beside").await;

        for hand in [Hand::Tendy(tend_sdk::TendyId::parse("upkeep").unwrap()), Hand::Person, Hand::Tend] {
            let answer = r2.verbs.act(&r2.caller(hand.clone()), board_of(&beside)).await;
            assert_eq!(refused_as(&answer), Some(&RefusalKind::Denied), "{hand:?} asked as a session: {answer:?}");
        }
    }

    #[tokio::test]
    async fn a_session_gives_the_person_a_file_and_reveals_one_only_on_a_desk_it_holds() {
        let r2 = Composed::new().await;
        let mine = r2.spawn("mine").await;
        let me = r2.caller(Hand::Session(mine.clone()));
        r2.fake.world.files.write_atomic(std::path::Path::new("/made/sheet.csv"), "a,b".to_owned().into()).await.unwrap();

        let given = r2.verbs.act(&me, Verb::Session(SessionCall::Give { path: "/made/sheet.csv".into() })).await;
        let missing = r2.verbs.act(&me, Verb::Session(SessionCall::Give { path: "/made/none.csv".into() })).await;
        let reveal = r2.verbs.act(&me, Verb::Session(SessionCall::Reveal { file: "src/app.rs".to_owned() })).await;

        let Answer::Done(given) = given else { panic!("the file was not given: {given:?}") };
        assert_eq!((given.fields()["name"].as_str(), given.fields()["bytes"].as_u64()), (Some("sheet.csv"), Some(3)));
        assert_eq!(refused_as(&missing), Some(&RefusalKind::Invalid), "a missing file was given: {missing:?}");
        assert_eq!(refused_as(&reveal), Some(&RefusalKind::Invalid), "this session works in no worktree, so it has no desk: {reveal:?}");
    }

    #[tokio::test]
    async fn a_monitor_whose_owner_no_session_is_refused_and_a_code_tendys_waits_on_d24() {
        let r2 = Composed::new().await;
        let woken = r2.spawn("woken").await;
        let spec =
            MonitorSpec { when: tend_sdk::When::Every(std::time::Duration::from_mins(5)), then: tend_sdk::Then::Wake { to: woken, body: "check".to_owned() } };

        let ghost = r2.verbs.act(&r2.caller(Hand::Session(SessionId::parse("ghost").unwrap())), Verb::Monitor(spec.clone())).await;
        let tendy = r2.verbs.act(&r2.caller(Hand::Tendy(tend_sdk::TendyId::parse("upkeep").unwrap())), Verb::Monitor(spec.clone())).await;
        let person = r2.verbs.act(&r2.caller(Hand::Person), Verb::Monitor(spec)).await;

        assert!(matches!(refused_as(&ghost), Some(RefusalKind::Unknown { .. })), "a monitor was added for a session no roster holds: {ghost:?}");
        assert_eq!(refused_as(&tendy), Some(&RefusalKind::Unreachable), "a code Tendy's monitor did not wait on D24: {tendy:?}");
        assert_eq!(refused_as(&person), Some(&RefusalKind::Denied), "the person owns a monitor: {person:?}");
    }
}
