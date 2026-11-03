//! The runs the person sees and cancels (D3's `runs` and `cancel`), the workflows a session runs
//! (D33 over D30's isolate) and a code Tendy started on another machine: each workflow pass and
//! each forwarded start is one listed run here, so one cancel ends every kind, and a forwarded
//! start ends on its machine too (D10's `Cancel`).

use std::sync::Arc;

use tend_isolate::Source;
use tend_link::{Links, Request};
use tend_mail::{Mail, Message};
use tend_runtime::Runtime;
use tend_sdk::{Answer, Caller, Cx, Done, Hand, SessionId};
use tend_tendies::Tendies;
use tend_wire::Procedure;
use tend_wire::next::{
    Refusal, RefusalKind, RunLine, RunOf, TendiesStart, TendyStart, WorkflowNode, WorkflowNodeState, WorkflowPhase, WorkflowRun, WorkflowShape,
};
use tend_workflows::{NodeState, RunId, Workflows};
use tend_world::MachineId;
use tokio::sync::watch;

use crate::reads;

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

/// Every run the runtime holds now, by its id.
pub(crate) fn list(runtime: &Runtime) -> Vec<RunLine> {
    runtime.runs().into_iter().map(|(run, what)| RunLine { run: run.to_string(), what }).collect()
}

/// The person's cancel: the run ends where it waits, `Gone`; one not running is refused `Gone`.
pub(crate) fn cancel(runtime: &Runtime, input: RunOf) -> Result<Done, Refusal> {
    let run = runtime.runs().into_iter().map(|(run, _)| run).find(|run| run.as_str() == input.run);
    match run.is_some_and(|run| runtime.cancel(&run)) {
        true => Ok(Done::new("cancelled", input.run)),
        false => Err(Refusal { kind: RefusalKind::Gone, why: format!("no run {} is running", input.run) }),
    }
}

/// Records the calling session's workflow and runs it to its end as one listed run, answering
/// D33's answer naming the run.
pub(crate) async fn run_workflow(runtime: &Runtime, workflows: &Workflows, session: &SessionId, caller: Option<Caller>, input: WorkflowRun) -> Answer {
    let recorded = match caller {
        Some(caller) => recorded(runtime, workflows, &caller, input).await,
        None => Err(Refusal { kind: RefusalKind::Gone, why: format!("{session} is not running here") }),
    };
    match recorded {
        Ok((cx, run)) => to_its_end(runtime, workflows, &cx, &run, session).await,
        Err(refusal) => Answer::Refused(refusal),
    }
}

async fn to_its_end(runtime: &Runtime, workflows: &Workflows, cx: &Cx, run: &RunId, session: &SessionId) -> Answer {
    runtime.run(format!("workflow {run} of {session}"), workflows.resume(cx, run)).await
}

async fn recorded(runtime: &Runtime, workflows: &Workflows, caller: &Caller, input: WorkflowRun) -> Result<(Cx, RunId), Refusal> {
    let cx = runtime.wear(caller)?;
    let run = workflows.run(&cx, Source::new(input.source)?, input.args).await?;
    Ok((cx, run))
}

/// How much of a workflow's answer its end's mail carries.
const END_AT_MOST: usize = 4_000;

/// The workflows a session starts with a tool. A tool answers within `TOOL_DEADLINE` and a workflow
/// may take hours, so each runs apart from the call that started it, as one listed run, and its end
/// reaches the session by mail, which waits while automations are off as a monitor's wake does.
pub(crate) struct Started {
    runtime: Runtime,
    workflows: Arc<Workflows>,
    mail: Arc<Mail>,
    automations: watch::Receiver<bool>,
}

impl Started {
    pub(crate) fn new(runtime: Runtime, workflows: Arc<Workflows>, mail: Arc<Mail>, automations: watch::Receiver<bool>) -> Started {
        Started { runtime, workflows, mail, automations }
    }

    /// Answers the run as soon as it is recorded; a script that does not read is refused here.
    pub(crate) async fn start(self: Arc<Self>, caller: &Caller, session: &SessionId, input: WorkflowRun) -> Answer {
        let (cx, run) = match recorded(&self.runtime, &self.workflows, caller, input).await {
            Ok(recorded) => recorded,
            Err(refusal) => return Answer::Refused(refusal),
        };
        let done = Done::new("run", run.as_str());
        let session = session.clone();
        tokio::spawn(async move {
            let answer = to_its_end(&self.runtime, &self.workflows, &cx, &run, &session).await;
            drop(cx);
            let said = serde_json::to_string(&answer).unwrap_or_else(|error| format!("its answer could not be written: {error}"));
            let body = format!("Workflow {run} ended: {}", said.chars().take(END_AT_MOST).collect::<String>());
            drop((answer, said));
            let mut automations = self.automations.clone();
            if automations.wait_for(|on| *on).await.is_err() {
                return;
            }
            if let Answer::Refused(refused) = self.mail.send(Hand::Tend, session.clone(), Message::new(body)).await {
                tracing::warn!(%run, %session, why = refused.why, "a workflow's end did not reach its session");
            }
        });
        Answer::Done(done)
    }
}

/// A workflow run as its code and its last pass draw it; a run nobody has draws nothing.
pub(crate) fn view(workflows: &Workflows, input: &RunOf) -> Result<WorkflowShape, Refusal> {
    let run = RunId::parse(&input.run).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: error.to_string() })?;
    let view = workflows.view(&run);
    let state = |state: NodeState| match state {
        NodeState::Starting => WorkflowNodeState::Starting,
        NodeState::Started(session) => WorkflowNodeState::Started { session },
        NodeState::Replayed(session) => WorkflowNodeState::Replayed { session },
        NodeState::Refused(answer) => WorkflowNodeState::Refused { answer },
    };
    Ok(WorkflowShape {
        phases: view.phases.into_iter().map(|phase| WorkflowPhase { name: phase.name, reached: phase.reached }).collect(),
        nodes: view.nodes.into_iter().map(|node| WorkflowNode { step: node.id.0, scarf: node.scarf, state: state(node.state) }).collect(),
        edges: view.edges.into_iter().map(|(from, to)| (from.0, to.0)).collect(),
    })
}

/// Starts a code Tendy on the machine `input` names: here through D24, on another machine over its
/// link, as one listed run here, so the person's cancel ends it there too.
pub(crate) async fn start_tendy(runtime: &Runtime, tendies: &Tendies, links: &Links, here: &MachineId, input: TendyStart, by: Hand) -> Answer {
    let machine = match MachineId::parse(&input.machine) {
        Ok(machine) => machine,
        Err(error) => return refused(RefusalKind::Invalid, error.to_string()),
    };
    if machine == *here {
        return reads::start_tendy(tendies, input, &by).await;
    }
    let link = links.borrow().get(&machine).cloned();
    let Some(link) = link else { return refused(RefusalKind::Unreachable, format!("this machine does not link to {machine}")) };
    let what = format!("tendies.start of {} forwarded to {machine}", input.scarf);
    let forwarded = async move {
        let input = match serde_json::to_value(&input) {
            Ok(input) => input,
            Err(error) => return refused(RefusalKind::Invalid, error.to_string()),
        };
        match link.request(&by, Request { procedure: TendiesStart::NAME.to_owned(), input }).await {
            Ok(answer) => serde_json::from_value(answer)
                .unwrap_or_else(|error| refused(RefusalKind::Invalid, format!("{machine} answered what is not an answer: {error}"))),
            Err(fault) => refused(RefusalKind::Machine(fault.clone()), fault.to_string()),
        }
    };
    runtime.run(what, forwarded).await
}
