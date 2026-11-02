//! Workflows as code: a script whose first statement is a pure-literal `meta` (its name and
//! phases), then a body of `agent()`, `parallel`, `pipeline` and `phase`, run by the isolate (D30) as
//! the session that ran it. Every step is journalled in the state document (D1) under a content key:
//! a hash of the previous step's key, the step's brief, scarf, model choice and answer schema, and
//! the versions. Each `agent()` starts a Tendy through that session's `Cx::start_once`, under the
//! run and that key, so a start whose journal entry was never written answers the same Tendy again.
//! Resuming a run re-runs its script: a step whose key the journal holds answers from it and starts
//! nothing, so an edited script replays up to its first changed step. The view is drawn from the
//! script's `meta` and the calls its last run made, never kept apart from the code.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use futures::FutureExt;
use futures::future::{AbortHandle, Abortable, BoxFuture};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tend_isolate::{AgentCall, Isolate, IsolateAnswer, IsolateApi, Source, StepId};
use tend_sdk::{Caller, Cx, ToolId, World};
use tend_state::{Change, Doc, Key, Writer};
use tend_wire::next::{Answer, Done, GardenId, Hand, Refusal, RefusalKind, ScarfId, SessionId};

tend_wire::ids! {
    /// One run of a workflow script.
    RunId
}

/// A node of a run's view: one `agent()` call, by its step.
pub type NodeId = StepId;

/// A workflow as it is drawn: the phases its `meta` names, and the steps its last run called, with
/// an edge into each step from each step it waited on.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct WorkflowView {
    pub phases: Vec<Phase>,
    pub nodes: Vec<Node>,
    pub edges: Vec<(NodeId, NodeId)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Phase {
    pub name: String,
    /// Whether the last run reached it.
    pub reached: bool,
}

/// One step: the scarf its Tendy wears and where it stands. Its board is its Tendy's.
#[derive(Debug, Clone, PartialEq)]
pub struct Node {
    pub id: NodeId,
    pub scarf: ScarfId,
    pub state: NodeState,
}

#[derive(Debug, Clone, PartialEq)]
pub enum NodeState {
    /// Its Tendy is being started.
    Starting,
    /// Started live in this run.
    Started(SessionId),
    /// Answered from the journal: the Tendy an earlier run started.
    Replayed(SessionId),
    /// Its start was not done.
    Refused(Answer),
}

#[derive(Deserialize)]
struct Meta {
    phases: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct KeptRun {
    garden: GardenId,
    session: SessionId,
    scarf: ScarfId,
    source: String,
    args: Value,
}

/// A journalled step: the Tendy it started and the answer its start gave.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    session: SessionId,
    answer: Answer,
}

fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

/// The phases a script's `meta` names.
// shortcut: `meta` must be a JSON literal (quoted keys); parse a JS object literal when scripts want unquoted keys.
fn meta(source: &str) -> Result<Meta, Refusal> {
    let invalid = |why: String| refusal(RefusalKind::Invalid, why);
    let (_, literal) = source.split_once("const meta =").ok_or_else(|| invalid("a workflow script starts with `const meta = {...}`".to_owned()))?;
    let parsed = serde_json::Deserializer::from_str(literal).into_iter::<Meta>().next();
    parsed.ok_or_else(|| invalid("its meta is empty".to_owned()))?.map_err(|error| invalid(format!("its meta is not a pure literal with phases: {error}")))
}

fn run_key(r: &RunId) -> Result<Key, Refusal> {
    Key::parse(&format!("workflows/{r}/run")).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))
}

fn step_key(r: &RunId, content: &str) -> Option<Key> {
    Key::parse(&format!("workflows/{r}/steps/{content}")).ok()
}

/// The step's content key, as hex.
fn content_key(previous: &str, call: &AgentCall, versions: &str) -> String {
    let model = call.model.as_ref().map_or_else(|| "-".to_owned(), |model| format!("+{model}"));
    let schema = call.schema.as_ref().map_or_else(|| "-".to_owned(), |schema| format!("+{schema}"));
    let mut hash = Sha256::new();
    for part in [previous, &call.brief.text, call.scarf.as_str(), &model, &schema, versions] {
        hash.update(part.len().to_le_bytes());
        hash.update(part.as_bytes());
    }
    hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect()
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What a run's last pass drew.
#[derive(Default)]
struct Drawn {
    nodes: Vec<Node>,
    edges: Vec<(NodeId, NodeId)>,
    reached: BTreeSet<String>,
}

struct Shared {
    writer: Arc<Writer>,
    versions: String,
    drawn: Mutex<BTreeMap<RunId, Drawn>>,
}

impl Shared {
    fn draw(&self, r: &RunId, f: impl FnOnce(&mut Drawn)) {
        f(lock(&self.drawn).entry(r.clone()).or_default());
    }

    async fn write(&self, key: Key, value: impl Serialize) -> Result<(), String> {
        let mut failed = None;
        let committed = self
            .writer
            .commit(|doc| match doc.put(key, value) {
                Ok(()) => Change::Write,
                Err(error) => {
                    failed = Some(error.to_string());
                    Change::Discard
                }
            })
            .await;
        failed.or_else(|| committed.err().map(|fault| fault.to_string())).map_or(Ok(()), Err)
    }
}

/// The isolate's way back for one pass of a run: a journal hit answers at once, a miss starts the
/// Tendy through the run's `Cx` and journals it.
struct RunApi {
    shared: Arc<Shared>,
    run: RunId,
    cx: Cx,
    previous: Mutex<String>,
}

impl RunApi {
    fn settle(&self, step: StepId, state: NodeState) {
        self.shared.draw(&self.run, |drawn| {
            if let Some(node) = drawn.nodes.iter_mut().find(|node| node.id == step) {
                node.state = state;
            }
        });
    }
}

impl IsolateApi for RunApi {
    fn call(&self, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        let tool = tool.clone();
        async move { self.cx.call(&tool, input).await }.boxed()
    }

    fn agent(&self, step: StepId, call: AgentCall) -> BoxFuture<'_, Answer> {
        let content = {
            let mut previous = lock(&self.previous);
            *previous = content_key(&previous, &call, &self.shared.versions);
            previous.clone()
        };
        self.shared.draw(&self.run, |drawn| {
            drawn.edges.extend(call.after.iter().map(|before| (*before, step)));
            drawn.nodes.push(Node { id: step, scarf: call.scarf.clone(), state: NodeState::Starting });
        });
        async move {
            let key = step_key(&self.run, &content);
            let doc: Arc<Doc> = self.shared.writer.watch().borrow().clone();
            if let Some(entry) = key.as_ref().and_then(|key| doc.get::<Entry>(key).ok().flatten()) {
                self.settle(step, NodeState::Replayed(entry.session.clone()));
                return entry.answer.clone();
            }
            let answer = self.cx.start_once(&format!("{}/{content}", self.run), &call.scarf, call.brief).await;
            let started = match &answer {
                Answer::Done(done) => done.fields().get("started").and_then(Value::as_str).and_then(|s| SessionId::parse(s).ok()),
                _ => None,
            };
            let Some(session) = started else {
                self.settle(step, NodeState::Refused(answer.clone()));
                return answer;
            };
            if let Some(key) = key {
                let _unjournalled_starts_once_again = self.shared.write(key, Entry { session: session.clone(), answer: answer.clone() }).await;
            }
            self.settle(step, NodeState::Started(session));
            answer
        }
        .boxed()
    }

    fn phase(&self, name: &str) {
        self.shared.draw(&self.run, |drawn| {
            drawn.reached.insert(name.to_owned());
        });
    }
}

/// The context a session acts in, wearing its scarf in its garden: how a run is run as its own
/// session whoever resumes it.
pub type Wear = Arc<dyn Fn(&Caller) -> Result<Cx, Refusal> + Send + Sync>;

pub struct Workflows {
    wear: Wear,
    isolate: Arc<Isolate>,
    world: World,
    shared: Arc<Shared>,
    running: Mutex<BTreeMap<RunId, (SessionId, AbortHandle)>>,
}

impl Workflows {
    /// Workflows journalled in `writer`'s document, each step's key holding `versions` (the build
    /// and the scarves a step may wear), so a new version replays nothing; `wear` gives each run its
    /// own session's context.
    pub fn new(isolate: Arc<Isolate>, writer: Arc<Writer>, w: World, versions: String, wear: Wear) -> Workflows {
        let shared = Arc::new(Shared { writer, versions, drawn: Mutex::default() });
        Workflows { wear, isolate, world: w, shared, running: Mutex::default() }
    }

    /// `r` as kept, when `by` is its own session or the person; anyone else is refused `Denied`,
    /// naming the session it is.
    fn owned(&self, r: &RunId, by: &Hand) -> Result<KeptRun, Refusal> {
        let kept = self.kept(r)?;
        match by {
            Hand::Person => Ok(kept),
            Hand::Session(s) if *s == kept.session => Ok(kept),
            _ => Err(refusal(RefusalKind::Denied, format!("{r} is {}'s; only it or the person changes it", kept.session))),
        }
    }

    fn kept(&self, r: &RunId) -> Result<KeptRun, Refusal> {
        let doc = self.shared.writer.watch().borrow().clone();
        match doc.get::<KeptRun>(&run_key(r)?) {
            Ok(Some(kept)) => Ok((*kept).clone()),
            Ok(None) => Err(refusal(RefusalKind::Unknown { closest: Vec::new() }, format!("no workflow run is called {r}"))),
            Err(error) => Err(refusal(RefusalKind::Unreachable, format!("the run {r} does not read: {error}"))),
        }
    }

    /// Records a run of `src` with `args` in the garden of `cx`'s session, which it runs as; it has
    /// run nothing yet, and `resume` runs it.
    ///
    /// # Errors
    /// `Invalid` when the caller is no session or the script has no literal `meta`.
    pub async fn run(&self, cx: &Cx, src: Source, args: Value) -> Result<RunId, Refusal> {
        let Hand::Session(session) = &cx.caller().who else {
            return Err(refusal(RefusalKind::Invalid, "a workflow runs as the session that runs it"));
        };
        meta(src.as_str())?;
        let r = RunId::parse(format!("run-{}", self.world.ids.mint())).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))?;
        let kept =
            KeptRun { garden: cx.caller().garden.clone(), session: session.clone(), scarf: cx.caller().scarf.clone(), source: src.as_str().to_owned(), args };
        self.shared.write(run_key(&r)?, kept).await.map_err(|why| refusal(RefusalKind::Unreachable, why))?;
        Ok(r)
    }

    /// The person or the run's own session changes a workflow only here, by its code; the next
    /// `resume` runs it.
    pub async fn edit(&self, by: &Hand, r: &RunId, src: Source) -> Answer {
        let edited = async {
            let kept = self.owned(r, by)?;
            meta(src.as_str())?;
            let kept = KeptRun { source: src.as_str().to_owned(), ..kept };
            self.shared.write(run_key(r)?, kept).await.map_err(|why| refusal(RefusalKind::Unreachable, why))
        };
        edited.await.map_or_else(Answer::Refused, |()| Answer::Done(Done::new("edited", r.as_str())))
    }

    /// Runs `r`'s script to its end as its own session, for `cx`'s caller, which is that session or
    /// the person: each step the journal holds answers from it, and only the rest start Tendies.
    pub async fn resume(&self, cx: &Cx, r: &RunId) -> Answer {
        let own = self.owned(r, &cx.caller().who).and_then(|kept| {
            let caller = Caller { who: Hand::Session(kept.session.clone()), scarf: kept.scarf.clone(), garden: kept.garden.clone() };
            Ok(((self.wear)(&caller)?, kept))
        });
        let (cx, kept) = match own {
            Ok(own) => own,
            Err(refused) => return Answer::Refused(refused),
        };
        let src = match Source::new(format!("const args = {};\n{}", kept.args, kept.source)) {
            Ok(src) => src,
            Err(refused) => return Answer::Refused(refused),
        };
        lock(&self.shared.drawn).insert(r.clone(), Drawn::default());
        let api = Arc::new(RunApi { shared: self.shared.clone(), run: r.clone(), cx, previous: Mutex::default() });
        let (stop, stopped) = AbortHandle::new_pair();
        lock(&self.running).insert(r.clone(), (kept.session.clone(), stop));
        let ran = Abortable::new(self.isolate.run(&kept.session, src, api), stopped).await;
        lock(&self.running).remove(r);
        let failed = |kind, why: String| Answer::Refused(refusal(kind, why));
        match ran {
            Err(_) => Answer::Done(Done::new("stopped", r.as_str())),
            Ok(IsolateAnswer::Returned(value)) => Answer::Done(Done::new("run", r.as_str()).with("returned", value)),
            Ok(IsolateAnswer::Threw(why) | IsolateAnswer::Cut(why)) => failed(RefusalKind::Invalid, why),
            Ok(IsolateAnswer::Crashed(why)) => failed(RefusalKind::Unreachable, format!("the run's child ended: {why}")),
            Ok(IsolateAnswer::Refused(refused)) => Answer::Refused(refused),
        }
    }

    /// `r` as it is drawn: its script's phases, then the steps its last pass in this daemon called.
    pub fn view(&self, r: &RunId) -> WorkflowView {
        let Ok(phases) = self.kept(r).and_then(|kept| meta(&kept.source)) else { return WorkflowView::default() };
        let drawn = lock(&self.shared.drawn);
        let drawn = drawn.get(r);
        WorkflowView {
            phases: phases.phases.into_iter().map(|name| Phase { reached: drawn.is_some_and(|d| d.reached.contains(&name)), name }).collect(),
            nodes: drawn.map(|d| d.nodes.clone()).unwrap_or_default(),
            edges: drawn.map(|d| d.edges.clone()).unwrap_or_default(),
        }
    }

    /// Stops each run whose session the `roster` no longer holds, as it changes, for as long as it
    /// tells: a workflow ends with the session that runs it, its journal kept for a resume.
    pub async fn follow(&self, mut roster: tokio::sync::watch::Receiver<Arc<tend_sdk::Roster>>) {
        loop {
            let live: BTreeSet<SessionId> = roster.borrow_and_update().entries.iter().map(|entry| entry.id.clone()).collect();
            lock(&self.running).retain(|_, (session, running)| {
                let keeps = live.contains(session);
                if !keeps {
                    running.abort();
                }
                keeps
            });
            if roster.changed().await.is_err() {
                return;
            }
        }
    }

    /// Stops `r`'s pass for its own session or the person, if one runs: its child ends, and what it
    /// journalled stays for a resume.
    pub fn stop(&self, by: &Hand, r: &RunId) -> Answer {
        if let Err(refused) = self.owned(r, by) {
            return Answer::Refused(refused);
        }
        match lock(&self.running).remove(r) {
            Some((_, running)) => {
                running.abort();
                Answer::Done(Done::new("stopped", r.as_str()))
            }
            None => Answer::Refused(refusal(RefusalKind::Gone, format!("{r} is not running"))),
        }
    }
}
