//! A program that plays turns a test scripted, behaving as the port requires: it reaches Tend's tools
//! only through the MCP server in its plan, runs its own commands only past the hook in its plan, and
//! takes no request its capabilities do not advertise. A launch names its conversation as it
//! starts: the one it continues, else a new one. Its traffic is its events as JSON lines, one event
//! to a message, and every delivery it took.

use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, Mutex};

use futures::channel::{mpsc, oneshot};
use futures::future::{pending, ready};
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use serde::Serialize;
use tend_world::World;

use crate::record::Traffic;
use crate::{
    BoxFuture, Capabilities, Delivery, DeliveryFault, Hand, Interrupt, ItemKind, ItemOutcome, ItemRef, LaunchPlan, LaunchRefusal, Launched, Mode, ModelRefusal,
    Program, ProgramEvent, ProgramName, Refusal, Resume, ResumeToken, Route, Running, SessionId, TurnEvent, TurnEvents, lock,
};

fn message(of: &impl Serialize) -> String {
    serde_json::to_string(of).unwrap_or_default()
}

/// One thing a scripted turn does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Step {
    Say(String),
    /// Calls one of Tend's tools, through the plan's MCP server.
    Call(String),
    /// Runs one of its own commands, past the plan's hook when it has one.
    Run(String),
    /// Starts one of its own agents in the background: its item stays open past the turn's end
    /// until `FakeProgram::report` names it.
    Agent(String),
    /// The model would not answer.
    Refused(ModelRefusal),
    /// The program ends, with its exit code when it has one; nothing after it plays.
    Exit(Option<i32>),
}

pub struct FakeProgram {
    name: ProgramName,
    can: Capabilities,
    world: World,
    turns: Arc<Mutex<VecDeque<Vec<Step>>>>,
    refused_deliveries: Arc<Mutex<VecDeque<String>>>,
    refused_stops: Arc<Mutex<VecDeque<String>>>,
    launches: Mutex<Vec<LaunchPlan>>,
    deliveries: Arc<Mutex<Vec<Delivery>>>,
    traffic: Arc<Mutex<Vec<Traffic>>>,
    /// Where each launch hears its agents report.
    reports: Mutex<Vec<mpsc::UnboundedSender<String>>>,
    compacts: bool,
}

impl FakeProgram {
    /// Where this program's own setup puts Tend's tools.
    pub const TOOLS_AT: &str = "the tools named `tend__<name>`";

    /// The file in its launch folder each launch writes the guidance it reads into, as a real
    /// program's port writes what its program reads at launch.
    pub const GUIDANCE: &str = "guidance.md";

    /// Runs its hook through `world`'s processes.
    pub fn new(name: ProgramName, can: Capabilities, world: World) -> FakeProgram {
        FakeProgram {
            name,
            can,
            world,
            turns: Arc::default(),
            refused_deliveries: Arc::default(),
            refused_stops: Arc::default(),
            launches: Mutex::default(),
            deliveries: Arc::default(),
            traffic: Arc::default(),
            reports: Mutex::default(),
            compacts: false,
        }
    }

    /// Its launches compact when asked: a turn of its own that reports `Compacting`, then
    /// `SessionReset`, and delivers `/compact <keep>`.
    #[must_use]
    pub fn compacting(mut self) -> FakeProgram {
        self.compacts = true;
        self
    }

    /// The next prompt plays `turn`; a prompt with no turn left plays an empty one.
    pub fn play(&self, turn: Vec<Step>) {
        lock(&self.turns).push_back(turn);
    }

    /// The next delivery it would take is refused with `why`, and no turn follows.
    pub fn refuse_delivery(&self, why: impl Into<String>) {
        lock(&self.refused_deliveries).push_back(why.into());
    }

    /// The next stop mid-turn is refused with `why`, and the turn runs on.
    pub fn refuse_stop(&self, why: impl Into<String>) {
        lock(&self.refused_stops).push_back(why.into());
    }

    /// Every agent named `agent` that a launch still runs reports: its item closes once that
    /// launch is between turns.
    pub fn report(&self, agent: &str) {
        lock(&self.reports).retain(|launch| launch.unbounded_send(agent.to_owned()).is_ok());
    }

    pub fn launches(&self) -> Vec<LaunchPlan> {
        lock(&self.launches).clone()
    }

    /// Every delivery a launch of this program took.
    pub fn deliveries(&self) -> Vec<Delivery> {
        lock(&self.deliveries).clone()
    }

    /// Everything its launches were sent and answered, in order: each delivery they took, and each
    /// event as the message it came in, once it was read.
    pub fn traffic(&self) -> Vec<Traffic> {
        lock(&self.traffic).clone()
    }

    fn start(&self, plan: LaunchPlan) -> Result<Box<dyn Running>, LaunchRefusal> {
        if plan.hook.is_some() != self.can.gated() {
            return Err(LaunchRefusal::Invalid(format!("{} takes a hook exactly when it is gated", self.name)));
        }
        if matches!(plan.resume, Some(Resume::Fork(_))) && !self.can.fork {
            return Err(LaunchRefusal::Invalid(format!("{} does not fork", self.name)));
        }
        lock(&self.launches).push(plan.clone());
        let conversation = match &plan.resume {
            Some(Resume::Continue(token)) => token.clone(),
            _ => ResumeToken(format!("conversation-{}", self.world.ids.mint())),
        };
        let launched =
            Launched { guidance: plan.guidance.render(Self::TOOLS_AT), tools_at: Self::TOOLS_AT.to_owned(), mcp: plan.mcp.clone(), hook: plan.hook.clone() };
        let (reports, heard) = mpsc::unbounded();
        lock(&self.reports).push(reports);
        Ok(Box::new(FakeRunning {
            world: self.world.clone(),
            plan,
            can: self.can,
            turns: self.turns.clone(),
            refused_deliveries: self.refused_deliveries.clone(),
            refused_stops: self.refused_stops.clone(),
            deliveries: self.deliveries.clone(),
            traffic: self.traffic.clone(),
            pending: VecDeque::from([Pending::Event(ProgramEvent::Launched(launched)), Pending::Event(ProgramEvent::Resumable(conversation))]),
            items: 0,
            agents: Vec::new(),
            reports: heard,
            busy: false,
            ended: false,
            compacts: self.compacts,
        }))
    }
}

impl Program for FakeProgram {
    fn name(&self) -> ProgramName {
        self.name.clone()
    }

    fn can(&self) -> Capabilities {
        self.can
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async move {
            let unwritten = |error: std::io::Error| LaunchRefusal::Missing(format!("{} was not written: {error}", plan.folder.display()));
            self.world.files.create_dir_all(&plan.folder).await.map_err(unwritten)?;
            let guidance = plan.guidance.render(Self::TOOLS_AT);
            self.world.files.write_atomic(&plan.folder.join(Self::GUIDANCE), guidance.into()).await.map_err(unwritten)?;
            self.start(plan)
        }
        .boxed()
    }

    /// A message of this program is one event as JSON; anything else says nothing.
    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        serde_json::from_str(message).into_iter().collect()
    }
}

#[derive(Clone)]
enum Pending {
    Event(ProgramEvent),
    /// A command waiting on the plan's hook, by the item it opened.
    Run(ItemRef, String),
}

struct FakeRunning {
    world: World,
    plan: LaunchPlan,
    can: Capabilities,
    turns: Arc<Mutex<VecDeque<Vec<Step>>>>,
    refused_deliveries: Arc<Mutex<VecDeque<String>>>,
    refused_stops: Arc<Mutex<VecDeque<String>>>,
    deliveries: Arc<Mutex<Vec<Delivery>>>,
    traffic: Arc<Mutex<Vec<Traffic>>>,
    pending: VecDeque<Pending>,
    /// How many items this launch has named; the program names its own.
    items: usize,
    /// Its agents still at work, by item and name, from when their item opened.
    agents: Vec<(ItemRef, String)>,
    reports: mpsc::UnboundedReceiver<String>,
    busy: bool,
    ended: bool,
    compacts: bool,
}

impl FakeRunning {
    /// Only a prompt plays a turn; the other modes are kept and play nothing.
    fn take(&mut self, d: Delivery) -> Result<(), DeliveryFault> {
        let supported = match d.mode {
            Mode::Prompt => true,
            Mode::Steer => self.can.steer,
            Mode::Queue => self.can.queue,
            Mode::FollowUp => self.can.follow_up,
        };
        if self.ended {
            return Err(DeliveryFault::Gone);
        }
        if !supported {
            return Err(DeliveryFault::Unsupported(d.mode));
        }
        if d.mode == Mode::Prompt && self.busy {
            return Err(DeliveryFault::Busy);
        }
        if let Some(why) = lock(&self.refused_deliveries).pop_front() {
            return Err(DeliveryFault::Refused(why));
        }
        let prompt = d.mode == Mode::Prompt;
        lock(&self.traffic).push(Traffic::Sent(message(&d)));
        lock(&self.deliveries).push(d);
        if prompt {
            self.play();
        }
        Ok(())
    }

    fn compaction(&mut self, keep: String) -> Result<(), DeliveryFault> {
        if !self.compacts {
            return Err(DeliveryFault::Refused("this program does not compact its context".to_owned()));
        }
        if self.ended {
            return Err(DeliveryFault::Gone);
        }
        if self.busy {
            return Err(DeliveryFault::Busy);
        }
        let d = Delivery::prompt(format!("/compact {keep}"));
        lock(&self.traffic).push(Traffic::Sent(message(&d)));
        lock(&self.deliveries).push(d);
        let events = [ProgramEvent::TurnStarted, ProgramEvent::Compacting, ProgramEvent::SessionReset, ProgramEvent::TurnEnded];
        self.pending.extend(events.map(Pending::Event));
        self.busy = true;
        Ok(())
    }

    fn item(&mut self) -> ItemRef {
        self.items += 1;
        ItemRef(format!("item-{}", self.items))
    }

    fn opened(item: &ItemRef, kind: ItemKind) -> Pending {
        Pending::Event(ProgramEvent::ItemOpened { item: item.clone(), kind })
    }

    fn done(item: ItemRef) -> Pending {
        Pending::Event(ProgramEvent::ItemClosed { item, outcome: ItemOutcome::Done })
    }

    fn played(&mut self, step: Step) -> Vec<Pending> {
        match step {
            Step::Say(text) => {
                let item = self.item();
                vec![Self::opened(&item, ItemKind::Message), Pending::Event(ProgramEvent::TextDelta { item: item.clone(), text }), Self::done(item)]
            }
            Step::Call(tool) => {
                let item = self.item();
                vec![Self::opened(&item, ItemKind::Tool { tool }), Self::done(item)]
            }
            Step::Run(line) => {
                let item = self.item();
                vec![Self::opened(&item, ItemKind::Command { line: line.clone() }), Pending::Run(item, line)]
            }
            Step::Agent(name) => vec![Self::opened(&self.item(), ItemKind::Agent { name })],
            Step::Refused(refusal) => vec![Pending::Event(ProgramEvent::ModelRefused(refusal))],
            Step::Exit(code) => vec![Pending::Event(ProgramEvent::Exited { code })],
        }
    }

    fn play(&mut self) {
        let steps = lock(&self.turns).pop_front().unwrap_or_default();
        let exit = steps.iter().position(|step| matches!(step, Step::Exit(_)));
        self.pending.push_back(Pending::Event(ProgramEvent::TurnStarted));
        for step in steps.into_iter().take(exit.map_or(usize::MAX, |at| at + 1)) {
            let played = self.played(step);
            self.pending.extend(played);
        }
        if exit.is_none() {
            self.pending.push_back(Pending::Event(ProgramEvent::TurnEnded));
        }
        self.busy = true;
    }

    /// Asks the plan's hook about `line`; only an answer that lets it run runs it.
    async fn gate(&self, item: ItemRef, line: String) -> ProgramEvent {
        let outcome = match &self.plan.hook {
            None => ItemOutcome::Done,
            Some(hook) => {
                let mut asked = tend_world::Command::new(hook.command.clone(), self.plan.cwd.clone()).args(hook.args.iter().cloned().chain([line]));
                asked.env = hook.env.clone().into_iter().collect();
                let answer = self.world.processes.run(asked).await;
                if answer.succeeded() { ItemOutcome::Done } else { ItemOutcome::Blocked { why: format!("the hook did not let it run: {:?}", answer.exit) } }
            }
        };
        ProgramEvent::ItemClosed { item, outcome }
    }

    /// Between turns, waits for its agents to report; a report closes the named agents' items.
    async fn next(&mut self) -> Option<ProgramEvent> {
        while self.pending.is_empty() && !self.ended {
            let Some(agent) = self.reports.next().await else { return pending().await };
            self.pending.extend(self.agents.extract_if(.., |(_, name)| *name == agent).map(|(item, _)| Self::done(item)));
        }
        let event = match self.pending.front()?.clone() {
            Pending::Event(event) => event,
            Pending::Run(item, line) => self.gate(item, line).await,
        };
        self.pending.pop_front();
        lock(&self.traffic).push(Traffic::Received(message(&event)));
        if let ProgramEvent::ItemOpened { item, kind: ItemKind::Agent { name } } = &event {
            self.agents.push((item.clone(), name.clone()));
        }
        self.ended = self.ended || matches!(event, ProgramEvent::Exited { .. });
        self.busy = self.busy && !self.ended && event != ProgramEvent::TurnEnded;
        Some(event)
    }
}

impl Running for FakeRunning {
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        ready(self.take(d)).boxed()
    }

    fn compacts(&self) -> bool {
        self.compacts
    }

    fn compact(&mut self, keep: String) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        ready(self.compaction(keep)).boxed()
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        futures::stream::unfold(self, |running| async move { running.next().await.map(|event| (event, running)) }).boxed()
    }

    /// Drops what is left of the running turn, which then ends, unless a refusal waits for this
    /// stop; between turns it does nothing.
    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        if !self.busy {
            return ready(Interrupt::NothingRunning).boxed();
        }
        let refused = lock(&self.refused_stops).pop_front();
        let answer = match refused {
            Some(why) => Interrupt::Refused(why),
            None => {
                self.pending = VecDeque::from([Pending::Event(ProgramEvent::TurnEnded)]);
                Interrupt::Accepted
            }
        };
        ready(answer).boxed()
    }
}

/// A switch asked mid-turn, and how it is answered once it lands.
type Held = (Route, oneshot::Sender<()>);

/// Turn events a test sends; every subscriber gets each one sent after it subscribed.
#[derive(Default)]
pub struct FakeTurnEvents {
    listeners: Mutex<Vec<mpsc::UnboundedSender<(SessionId, TurnEvent)>>>,
    switches: Mutex<Vec<(SessionId, Route)>>,
    asked_again: Mutex<Vec<SessionId>>,
    notices: Mutex<Vec<(SessionId, String)>>,
    wakes: Mutex<Vec<(SessionId, String)>>,
    notes: Mutex<Vec<(SessionId, String, serde_json::Value)>>,
    /// Each session whose turn has started and not ended, with the switches asked meanwhile.
    turns: Mutex<BTreeMap<SessionId, Vec<Held>>>,
}

impl FakeTurnEvents {
    /// Sends `event`; an ended turn's held switches land right after it, each answered as it lands.
    pub fn send(&self, s: SessionId, event: TurnEvent) {
        let held = match event {
            TurnEvent::Started => {
                lock(&self.turns).entry(s.clone()).or_default();
                Vec::new()
            }
            TurnEvent::Ended => lock(&self.turns).remove(&s).unwrap_or_default(),
            _ => Vec::new(),
        };
        let mut listeners = lock(&self.listeners);
        let mut tell = |event: TurnEvent| listeners.retain(|listener| listener.unbounded_send((s.clone(), event.clone())).is_ok());
        tell(event);
        for (to, landed) in held {
            tell(TurnEvent::Switched(to));
            let _ = landed.send(());
        }
    }

    /// Every switch asked for, in order.
    pub fn asked_again(&self) -> Vec<SessionId> {
        lock(&self.asked_again).clone()
    }

    pub fn switches(&self) -> Vec<(SessionId, Route)> {
        lock(&self.switches).clone()
    }

    /// Every notice told, in order.
    pub fn notices(&self) -> Vec<(SessionId, String)> {
        lock(&self.notices).clone()
    }

    /// Every wake, in order.
    pub fn wakes(&self) -> Vec<(SessionId, String)> {
        lock(&self.wakes).clone()
    }

    /// Every note put in a conversation, in order.
    pub fn notes(&self) -> Vec<(SessionId, String, serde_json::Value)> {
        lock(&self.notes).clone()
    }
}

impl TurnEvents for FakeTurnEvents {
    fn subscribe(&self) -> BoxStream<'static, (SessionId, TurnEvent)> {
        let (listener, events) = mpsc::unbounded();
        lock(&self.listeners).push(listener);
        events.boxed()
    }

    /// Lands, and answers, at once between turns; asked mid-turn, once that turn ends.
    fn switch(&self, s: &SessionId, to: Route) -> BoxFuture<'_, Result<(), Refusal>> {
        lock(&self.switches).push((s.clone(), to.clone()));
        let mut turns = lock(&self.turns);
        if let Some(held) = turns.get_mut(s) {
            let (landed, answered) = oneshot::channel();
            held.push((to, landed));
            answered.map(|_| Ok(())).boxed()
        } else {
            drop(turns);
            self.send(s.clone(), TurnEvent::Switched(to));
            ready(Ok(())).boxed()
        }
    }

    fn ask_again(&self, s: &SessionId) -> BoxFuture<'_, Result<(), Refusal>> {
        lock(&self.asked_again).push(s.clone());
        ready(Ok(())).boxed()
    }

    fn notify(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>> {
        lock(&self.notices).push((s.clone(), words));
        ready(Ok(())).boxed()
    }

    fn wake(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>> {
        lock(&self.wakes).push((s.clone(), words));
        ready(Ok(())).boxed()
    }

    fn note(&self, s: &SessionId, text: String, detail: serde_json::Value) -> BoxFuture<'_, Result<(), Refusal>> {
        lock(&self.notes).push((s.clone(), text, detail));
        ready(Ok(())).boxed()
    }

    /// Heard at once as stopped by `by`; the test ends the turn.
    fn stop(&self, s: &SessionId, by: Hand) -> BoxFuture<'_, Result<(), Refusal>> {
        self.send(s.clone(), TurnEvent::Stopped(by));
        ready(Ok(())).boxed()
    }
}
