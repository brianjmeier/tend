//! A program that plays turns a test scripted, behaving as the port requires: it reaches Tend's tools
//! only through the MCP server in its plan, and runs its own commands only past the hook in its plan.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use futures::channel::mpsc;
use futures::future::{pending, ready};
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use tend_world::World;

use crate::{
    BoxFuture, Capabilities, CommandOutcome, Delivery, DeliveryFault, Interrupt, LandingReason, LaunchPlan, LaunchRefusal, Launched, Mode, ModelChoice,
    Program, ProgramEvent, ProgramName, Refusal, Running, SessionId, TurnEvent, TurnEvents, Until,
};

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// One thing a scripted turn does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Step {
    Say(String),
    /// Calls one of Tend's tools, through the plan's MCP server.
    Call(String),
    /// Runs one of its own commands, past the plan's hook when it has one.
    Run(String),
    /// The model would not answer.
    Refused(LandingReason, Until),
    /// The program ends, with its exit code when it has one; nothing after it plays.
    Exit(Option<i32>),
}

pub struct FakeProgram {
    name: ProgramName,
    can: Capabilities,
    world: World,
    turns: Arc<Mutex<VecDeque<Vec<Step>>>>,
    refused_stops: Arc<Mutex<VecDeque<String>>>,
    launches: Mutex<Vec<LaunchPlan>>,
    deliveries: Arc<Mutex<Vec<Delivery>>>,
}

impl FakeProgram {
    /// Where this program's own setup puts Tend's tools.
    pub const TOOLS_AT: &str = "the tools named `tend__<name>`";

    /// Runs its hook through `world`'s processes.
    pub fn new(name: ProgramName, can: Capabilities, world: World) -> FakeProgram {
        FakeProgram { name, can, world, turns: Arc::default(), refused_stops: Arc::default(), launches: Mutex::default(), deliveries: Arc::default() }
    }

    /// The next prompt plays `turn`; a prompt with no turn left plays an empty one.
    pub fn play(&self, turn: Vec<Step>) {
        lock(&self.turns).push_back(turn);
    }

    /// The next stop mid-turn is refused with `why`, and the turn runs on.
    pub fn refuse_stop(&self, why: impl Into<String>) {
        lock(&self.refused_stops).push_back(why.into());
    }

    pub fn launches(&self) -> Vec<LaunchPlan> {
        lock(&self.launches).clone()
    }

    /// Every delivery a launch of this program took.
    pub fn deliveries(&self) -> Vec<Delivery> {
        lock(&self.deliveries).clone()
    }

    fn start(&self, plan: LaunchPlan) -> Result<Box<dyn Running>, LaunchRefusal> {
        if plan.hook.is_some() != self.can.blocking_hook {
            return Err(LaunchRefusal::Invalid(format!("{} takes a hook exactly when it has a blocking one", self.name)));
        }
        lock(&self.launches).push(plan.clone());
        let launched =
            Launched { guidance: plan.guidance.render(Self::TOOLS_AT), tools_at: Self::TOOLS_AT.to_owned(), mcp: plan.mcp.clone(), hook: plan.hook.clone() };
        Ok(Box::new(FakeRunning {
            world: self.world.clone(),
            plan,
            can: self.can,
            turns: self.turns.clone(),
            refused_stops: self.refused_stops.clone(),
            deliveries: self.deliveries.clone(),
            pending: VecDeque::from([Pending::Event(ProgramEvent::Launched(launched))]),
            busy: false,
            ended: false,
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
        ready(self.start(plan)).boxed()
    }
}

#[derive(Clone)]
enum Pending {
    Event(ProgramEvent),
    Run(String),
}

struct FakeRunning {
    world: World,
    plan: LaunchPlan,
    can: Capabilities,
    turns: Arc<Mutex<VecDeque<Vec<Step>>>>,
    refused_stops: Arc<Mutex<VecDeque<String>>>,
    deliveries: Arc<Mutex<Vec<Delivery>>>,
    pending: VecDeque<Pending>,
    busy: bool,
    ended: bool,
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
        let prompt = d.mode == Mode::Prompt;
        lock(&self.deliveries).push(d);
        if prompt {
            self.play();
        }
        Ok(())
    }

    fn play(&mut self) {
        let steps = lock(&self.turns).pop_front().unwrap_or_default();
        let exit = steps.iter().position(|step| matches!(step, Step::Exit(_)));
        let played = steps.into_iter().take(exit.map_or(usize::MAX, |at| at + 1)).map(|step| match step {
            Step::Say(text) => Pending::Event(ProgramEvent::Said { text }),
            Step::Call(tool) => Pending::Event(ProgramEvent::ToolCalled { through: self.plan.mcp.clone(), tool }),
            Step::Run(line) => Pending::Run(line),
            Step::Refused(reason, until) => Pending::Event(ProgramEvent::ModelRefused { reason, until }),
            Step::Exit(code) => Pending::Event(ProgramEvent::Exited { code }),
        });
        self.pending.push_back(Pending::Event(ProgramEvent::TurnStarted));
        self.pending.extend(played);
        if exit.is_none() {
            self.pending.push_back(Pending::Event(ProgramEvent::TurnEnded));
        }
        self.busy = true;
    }

    /// Asks the plan's hook about `line`; only an answer that lets it run runs it.
    async fn gate(&self, line: String) -> ProgramEvent {
        let outcome = match &self.plan.hook {
            None => CommandOutcome::Ran,
            Some(hook) => {
                let asked = tend_world::Command::new(hook.command.clone(), self.plan.cwd.clone()).args(hook.args.iter().cloned().chain([line.clone()]));
                let answer = self.world.processes.run(asked).await;
                if answer.succeeded() {
                    CommandOutcome::Ran
                } else {
                    CommandOutcome::Blocked { why: format!("the hook did not let it run: {:?}", answer.exit) }
                }
            }
        };
        ProgramEvent::Command { line, outcome }
    }

    async fn next(&mut self) -> Option<ProgramEvent> {
        let front = match (self.pending.front(), self.ended) {
            (Some(front), _) => front.clone(),
            (None, true) => return None,
            (None, false) => return pending().await,
        };
        let event = match front {
            Pending::Event(event) => event,
            Pending::Run(line) => self.gate(line).await,
        };
        self.pending.pop_front();
        self.ended = self.ended || matches!(event, ProgramEvent::Exited { .. });
        self.busy = self.busy && !self.ended && event != ProgramEvent::TurnEnded;
        Some(event)
    }
}

impl Running for FakeRunning {
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        ready(self.take(d)).boxed()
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

/// Turn events a test sends; every subscriber gets each one sent after it subscribed.
#[derive(Default)]
pub struct FakeTurnEvents {
    listeners: Mutex<Vec<mpsc::UnboundedSender<(SessionId, TurnEvent)>>>,
    switches: Mutex<Vec<(SessionId, ModelChoice)>>,
}

impl FakeTurnEvents {
    pub fn send(&self, s: SessionId, event: TurnEvent) {
        lock(&self.listeners).retain(|listener| listener.unbounded_send((s.clone(), event.clone())).is_ok());
    }

    /// Every switch asked for, in order.
    pub fn switches(&self) -> Vec<(SessionId, ModelChoice)> {
        lock(&self.switches).clone()
    }
}

impl TurnEvents for FakeTurnEvents {
    fn subscribe(&self) -> BoxStream<'static, (SessionId, TurnEvent)> {
        let (listener, events) = mpsc::unbounded();
        lock(&self.listeners).push(listener);
        events.boxed()
    }

    /// Lands at once: a fake has no turn to wait out.
    fn switch(&self, s: &SessionId, to: ModelChoice) -> BoxFuture<'_, Result<(), Refusal>> {
        lock(&self.switches).push((s.clone(), to.clone()));
        self.send(s.clone(), TurnEvent::Switched(to));
        ready(Ok(())).boxed()
    }
}
