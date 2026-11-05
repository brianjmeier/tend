#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D33 over D30's isolate: each test's script runs in the embedded engine, `tend_sdk::testing::Garden`
//! answers each step's start, and D1 on in-memory files holds the journal.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::channel::oneshot;
use serde_json::{Value, json};
use tend_isolate::{Isolate, Source, StepId};
use tend_sdk::testing::{FakeLookup, Garden};
use tend_sdk::world::{Bytes, FakeWorld, FileKind, Files, Lock, LockFault, MemFiles};
use tend_sdk::{
    Answer, BoxFuture, Caller, Cx, Done, GardenId, Hand, MachineId, RefusalKind, RosterEntry, Scarf, ScarfId, Schema, SessionId, TemplateId, Tool, ToolId,
    Toolset, WorkState,
};
use tend_state::Writer;
use tend_workflows::{NodeState, Phase, RunId, Wear, WorkflowView, Workflows};

fn scarf(name: &str) -> ScarfId {
    ScarfId::parse(name).unwrap()
}

fn dies() -> ToolId {
    ToolId::parse("daemon.dies").unwrap()
}

fn worn(name: &str) -> Scarf {
    Scarf {
        id: scarf(name),
        code_only: false,
        tools: vec![dies()],
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
        helpers: Vec::new(),
    }
}

fn runner() -> SessionId {
    SessionId::parse("s-runner").unwrap()
}

/// Stands for the daemon dying: its first call tells the test and never answers, so the test
/// drops the pass there; every later call answers at once.
#[derive(Default)]
struct Dies {
    reached: Mutex<Option<oneshot::Sender<()>>>,
}

impl Tool for Dies {
    fn id(&self) -> ToolId {
        dies()
    }

    fn input(&self) -> Schema {
        Schema(json!({ "type": "object" }))
    }

    fn call<'a>(&'a self, _cx: &'a Cx, _input: Value) -> BoxFuture<'a, Answer> {
        match self.reached.lock().unwrap().take() {
            Some(reached) => {
                let _ = reached.send(());
                futures::future::pending().boxed()
            }
            None => futures::future::ready(Answer::Done(Done::new("lived", true))).boxed(),
        }
    }
}

/// In-memory files that refuse every write while `full`, as a full disk would.
struct Disk {
    inner: Arc<MemFiles>,
    full: AtomicBool,
}

impl Disk {
    fn refuse(&self) -> Option<io::Result<()>> {
        self.full.load(Ordering::SeqCst).then(|| Err(io::Error::new(io::ErrorKind::StorageFull, "the disk is full")))
    }
}

impl Files for Disk {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>> {
        self.inner.read(p)
    }

    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.refuse().map_or_else(|| self.inner.write_atomic(p, b), |refused| futures::future::ready(refused).boxed())
    }

    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.refuse().map_or_else(|| self.inner.write_private(p, b), |refused| futures::future::ready(refused).boxed())
    }

    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.inner.create_dir_all(p)
    }

    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>> {
        Files::symlink(&*self.inner, original, link)
    }

    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>> {
        self.inner.list(p)
    }

    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.refuse().map_or_else(|| self.inner.rename(from, to), |refused| futures::future::ready(refused).boxed())
    }

    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.refuse().map_or_else(|| self.inner.remove(p), |refused| futures::future::ready(refused).boxed())
    }

    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>> {
        self.inner.kind(p)
    }

    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>> {
        self.inner.canonicalize(p)
    }

    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>> {
        self.inner.lock(p, holder)
    }
}

/// The garden's way to the context a run's own session acts in.
fn wearing(garden: &Arc<Garden>) -> Wear {
    let garden = garden.clone();
    Arc::new(move |caller: &Caller| garden.wear_as(&caller.scarf, caller.who.clone()))
}

struct Bench {
    fake: FakeWorld,
    garden: Arc<Garden>,
    writer: Arc<Writer>,
    disk: Arc<Disk>,
    isolate: Arc<Isolate>,
    dies: Arc<Dies>,
    workflows: Workflows,
    cx: Cx,
}

impl Bench {
    async fn new() -> Bench {
        let fake = FakeWorld::new();
        let dies = Arc::new(Dies::default());
        let toolset = Toolset { id: "daemon".parse().unwrap(), tools: vec![dies.clone()], settings: Vec::new(), secrets: Vec::new() };
        let garden = Arc::new(Garden::new(vec![toolset], ["runner", "drafter", "checker"].map(worn).to_vec()));
        garden.roster().put(RosterEntry {
            id: runner(),
            callsign: "runner".to_owned(),
            scarf: scarf("runner"),
            garden: GardenId::parse("garden").unwrap(),
            host: MachineId::parse("mac").unwrap(),
            worktree: None,
            state: WorkState::Idle,
            parent: None,
        });
        let isolate = Arc::new(Isolate::new(fake.world.clone(), Arc::new(FakeLookup::new(garden.roster().clone()))));
        let disk = Arc::new(Disk { inner: fake.files.clone(), full: AtomicBool::new(false) });
        let mut world = fake.world.clone();
        world.files = disk.clone();
        let (writer, _) = Writer::open(Path::new("/data/state"), &world).await.unwrap();
        let writer = Arc::new(writer);
        let workflows = Workflows::new(isolate.clone(), writer.clone(), fake.world.clone(), "tend-1".to_owned(), wearing(&garden));
        let cx = garden.wear_as(&scarf("runner"), Hand::Session(runner())).unwrap();
        Bench { fake, garden, writer, disk, isolate, dies, workflows, cx }
    }

    /// The workflows again on the same journal, at other versions.
    fn at_versions(&self, versions: &str) -> Workflows {
        Workflows::new(self.isolate.clone(), self.writer.clone(), self.fake.world.clone(), versions.to_owned(), wearing(&self.garden))
    }

    fn starts(&self) -> Vec<String> {
        self.garden.record().starts.into_iter().map(|start| start.brief.text).collect()
    }

    async fn run(&self, steps: &[Value]) -> RunId {
        self.workflows.run(&self.cx, script(steps), json!({ "notes": "q3" })).await.unwrap()
    }

    /// Resumes `r` to its end and hands back what its script returned.
    async fn pass(&self, workflows: &Workflows, r: &RunId) -> Value {
        returned(&workflows.resume(&self.cx, r).await)
    }

    /// Resumes `r` until its script calls `daemon.dies`, and drops the pass there.
    async fn dies_in(&self, workflows: &Workflows, r: &RunId) {
        let (reached, dying) = oneshot::channel();
        *self.dies.reached.lock().unwrap() = Some(reached);
        let resumed = workflows.resume(&self.cx, r).fuse();
        let mut resumed = std::pin::pin!(resumed);
        futures::select! {
            ended = resumed => panic!("the pass ended before it reached daemon.dies: {ended:?}"),
            _ = dying.fuse() => {}
        }
    }
}

/// A script that makes `steps` one after another and returns their answers; a step that is
/// `"dies"` calls `daemon.dies` instead.
fn script(steps: &[Value]) -> Source {
    let meta = json!({ "name": "notes", "phases": ["draft", "check"] });
    let body: String = steps
        .iter()
        .map(|step| match step.as_str() {
            Some("dies") => "await call(\"daemon.dies\", {});\n".to_owned(),
            _ => format!("answers.push(await agent({step}));\n"),
        })
        .collect();
    Source::new(format!("const meta = {meta};\nphase(\"draft\");\nconst answers = [];\n{body}return answers;")).unwrap()
}

fn step(scarf: &str, brief: &str) -> Value {
    json!({ "scarf": scarf, "brief": brief })
}

fn returned(answer: &Answer) -> Value {
    match answer {
        Answer::Done(done) => done.fields()["returned"].clone(),
        other => panic!("the run did not return: {other:?}"),
    }
}

fn states(view: &WorkflowView) -> Vec<&'static str> {
    view.nodes
        .iter()
        .map(|node| match node.state {
            NodeState::Starting => "starting",
            NodeState::Started(_) => "started",
            NodeState::Replayed(_) => "replayed",
            NodeState::Refused(_) => "refused",
        })
        .collect()
}

fn tendies(view: &WorkflowView) -> Vec<SessionId> {
    view.nodes
        .iter()
        .filter_map(|node| match &node.state {
            NodeState::Started(s) | NodeState::Replayed(s) => Some(s.clone()),
            _ => None,
        })
        .collect()
}

fn five() -> Vec<Value> {
    ["outline", "draft", "edit", "check", "publish"].iter().map(|brief| step("drafter", brief)).collect()
}

// traces: D33 keep "A step's journal key is a content key: a hash of the previous step's key, its brief, its scarf, its model choice, its answer schema and the versions"
#[tokio::test]
async fn a_steps_key_changes_with_its_model_choice_its_answer_schema_and_the_versions_and_every_step_after_it_runs_live() {
    let bench = Bench::new().await;
    let steps = vec![step("drafter", "draft the notes"), step("checker", "check the notes"), step("drafter", "publish the notes")];
    let r = bench.run(&steps).await;
    let first = bench.pass(&bench.workflows, &r).await;

    let again = bench.pass(&bench.workflows, &r).await;
    assert_eq!(again, first, "an unchanged script answers every step from the journal");
    assert_eq!(bench.starts().len(), 3);

    let mut modelled = steps.clone();
    modelled[1]["model"] = json!("deepseek/flash");
    bench.workflows.edit(&Hand::Person, &r, script(&modelled)).await;
    bench.pass(&bench.workflows, &r).await;
    assert_eq!(bench.starts()[3..], ["check the notes", "publish the notes"], "a new model choice runs that step and the rest live");

    let mut schemed = modelled.clone();
    schemed[2]["schema"] = json!({ "type": "object" });
    bench.workflows.edit(&Hand::Person, &r, script(&schemed)).await;
    bench.pass(&bench.workflows, &r).await;
    assert_eq!(bench.starts()[5..], ["publish the notes"]);

    bench.pass(&bench.at_versions("tend-2"), &r).await;
    assert_eq!(bench.starts().len(), 9, "new versions replay nothing");
}

// traces: D33 keep "An edited script replays exactly up to its first changed step and runs the rest live"
// traces: D33 test "Editing the third of five steps of a finished run and resuming it answers the first two from the journal, starts the third, fourth and fifth live, and starts no Tendy for the first two"
#[tokio::test]
async fn editing_the_third_of_five_steps_replays_the_first_two_and_runs_the_last_three_live() {
    let bench = Bench::new().await;
    let r = bench.run(&five()).await;
    let first = bench.pass(&bench.workflows, &r).await;
    let before = tendies(&bench.workflows.view(&r));

    let mut edited = five();
    edited[2] = step("drafter", "edit for tone");
    assert!(matches!(bench.workflows.edit(&Hand::Person, &r, script(&edited)).await, Answer::Done(_)));
    let second = bench.pass(&bench.workflows, &r).await;

    assert_eq!(second.as_array().unwrap()[..2], first.as_array().unwrap()[..2]);
    assert_eq!(bench.starts()[5..], ["edit for tone", "check", "publish"]);
    let view = bench.workflows.view(&r);
    assert_eq!(states(&view), ["replayed", "replayed", "started", "started", "started"]);
    assert_eq!(tendies(&view)[..2], before[..2], "the first two are the Tendies the first run started");
}

// traces: D33 test "A run that dies after two of four steps is resumed by re-running the script: the two journalled steps answer from the journal and start no Tendy, the other two start once each"
#[tokio::test]
async fn a_run_that_dies_after_two_of_four_steps_resumes_with_the_two_from_the_journal_and_starts_the_other_two_once() {
    let bench = Bench::new().await;
    let r = bench.run(&[step("drafter", "one"), step("drafter", "two"), json!("dies"), step("drafter", "three"), step("drafter", "four")]).await;

    bench.dies_in(&bench.workflows, &r).await;
    assert_eq!(bench.starts(), ["one", "two"]);

    let resumed = bench.pass(&bench.workflows, &r).await;

    assert_eq!(resumed.as_array().map(Vec::len), Some(4));
    assert_eq!(bench.starts(), ["one", "two", "three", "four"]);
    assert_eq!(states(&bench.workflows.view(&r)), ["replayed", "replayed", "started", "started"]);
}

#[tokio::test]
async fn a_step_whose_start_answered_but_was_never_journalled_answers_the_same_tendy_on_resume_and_starts_none() {
    let bench = Bench::new().await;
    let r = bench.run(&[step("drafter", "one"), step("drafter", "two")]).await;

    bench.disk.full.store(true, Ordering::SeqCst);
    let first = bench.pass(&bench.workflows, &r).await;
    bench.disk.full.store(false, Ordering::SeqCst);
    let second = bench.pass(&bench.workflows, &r).await;

    assert_eq!(second, first);
    assert_eq!(bench.starts(), ["one", "two"]);
}

#[tokio::test]
async fn two_runs_of_one_script_each_start_their_own_tendies() {
    let bench = Bench::new().await;
    let steps = [step("drafter", "draft")];
    let (one, two) = (bench.run(&steps).await, bench.run(&steps).await);

    let first = bench.pass(&bench.workflows, &one).await;
    let second = bench.pass(&bench.workflows, &two).await;

    assert_ne!(first, second);
    assert_eq!(bench.starts(), ["draft", "draft"]);
}

// traces: D33 test "WorkflowView.nodes is exactly the agent() calls IsolateApi reported, in order, each with its Tendy and state; a step deleted from the script is gone from the view and never spawns on a re-run"
#[tokio::test]
async fn the_view_is_exactly_the_steps_the_last_run_called_and_a_deleted_step_is_gone_and_never_starts_again() {
    let bench = Bench::new().await;
    let three = vec![step("drafter", "draft"), step("checker", "check"), step("drafter", "publish")];
    let r = bench.run(&three).await;
    bench.pass(&bench.workflows, &r).await;

    let view = bench.workflows.view(&r);
    let nodes: Vec<(StepId, ScarfId)> = view.nodes.iter().map(|node| (node.id, node.scarf.clone())).collect();
    assert_eq!(nodes, [(StepId(1), scarf("drafter")), (StepId(2), scarf("checker")), (StepId(3), scarf("drafter"))]);
    assert_eq!(states(&view), ["started", "started", "started"]);
    assert_eq!(view.edges, [(StepId(1), StepId(2)), (StepId(2), StepId(3))]);

    bench.workflows.edit(&Hand::Person, &r, script(&[three[0].clone(), three[2].clone()])).await;
    bench.pass(&bench.workflows, &r).await;

    let view = bench.workflows.view(&r);
    let nodes: Vec<ScarfId> = view.nodes.iter().map(|node| node.scarf.clone()).collect();
    assert_eq!(nodes, [scarf("drafter"), scarf("drafter")]);
    assert_eq!(states(&view), ["replayed", "started"]);
    assert_eq!(bench.starts(), ["draft", "check", "publish", "publish"], "the deleted step never starts again");
}

// traces: D33 not "A workflow shape kept apart from its code"
#[tokio::test]
async fn the_phases_are_the_scripts_meta_before_it_runs_and_follow_an_edit_of_its_code() {
    let bench = Bench::new().await;
    let r = bench.run(&[step("drafter", "draft")]).await;
    let phase = |name: &str, reached| Phase { name: name.to_owned(), reached };

    assert_eq!(bench.workflows.view(&r), WorkflowView { phases: vec![phase("draft", false), phase("check", false)], nodes: Vec::new(), edges: Vec::new() });
    bench.pass(&bench.workflows, &r).await;
    assert_eq!(bench.workflows.view(&r).phases, [phase("draft", true), phase("check", false)]);

    let outlined = Source::new(r#"const meta = {"name": "notes", "phases": ["outline", "draft", "check"]}; return 1;"#).unwrap();
    bench.workflows.edit(&Hand::Person, &r, outlined).await;
    assert_eq!(bench.workflows.view(&r).phases.iter().map(|phase| phase.name.as_str()).collect::<Vec<_>>(), ["outline", "draft", "check"]);

    let refused = bench.workflows.edit(&Hand::Person, &r, Source::new("return 1").unwrap()).await;
    assert!(matches!(refused, Answer::Refused(ref refusal) if refusal.kind == RefusalKind::Invalid), "{refused:?}");
    assert_eq!(bench.workflows.view(&r).phases.len(), 3, "a script with no meta changes nothing");
}

#[tokio::test]
async fn steps_started_after_parallel_steps_answered_draw_an_edge_from_each_and_the_scripts_args_reach_it() {
    let bench = Bench::new().await;
    let src = r#"const meta = {"name": "tiny", "phases": ["draft", "check"]};
        const [a, b] = await parallel(() => agent({ scarf: "drafter", brief: "draft " + args.notes }), () => agent({ scarf: "drafter", brief: "outline" }));
        return await agent({ scarf: "checker", brief: "check " + a.started + " and " + b.started });"#;
    let r = bench.workflows.run(&bench.cx, Source::new(src).unwrap(), json!({ "notes": "q3" })).await.unwrap();

    bench.pass(&bench.workflows, &r).await;

    assert_eq!(bench.workflows.view(&r).edges, [(StepId(1), StepId(3)), (StepId(2), StepId(3))]);
    let starts = bench.starts();
    assert_eq!(starts[..2], ["draft q3", "outline"]);
    let started = tendies(&bench.workflows.view(&r));
    assert_eq!(starts[2], format!("check {} and {}", started[0], started[1]));
}

#[tokio::test]
async fn stopping_a_run_ends_its_pass_and_keeps_what_it_journalled() {
    let bench = Bench::new().await;
    let r = bench.run(&[step("drafter", "one"), json!("dies"), step("drafter", "two")]).await;
    let (reached, dying) = oneshot::channel();
    *bench.dies.reached.lock().unwrap() = Some(reached);
    let stop = async {
        dying.await.unwrap();
        assert!(matches!(bench.workflows.stop(&Hand::Person, &r), Answer::Done(_)));
    };

    let (stopped, ()) = futures::join!(bench.workflows.resume(&bench.cx, &r), stop);

    assert!(matches!(stopped, Answer::Done(ref done) if done.fields().contains_key("stopped")), "{stopped:?}");
    assert!(matches!(bench.workflows.stop(&Hand::Person, &r), Answer::Refused(ref refusal) if refusal.kind == RefusalKind::Gone));
    bench.pass(&bench.workflows, &r).await;
    assert_eq!(bench.starts(), ["one", "two"]);
}

// traces: D33 keep "A run stops when its session leaves the roster, its journal kept for a resume"
#[tokio::test]
async fn a_run_whose_session_ends_stops_with_it_and_keeps_what_it_journalled() {
    let bench = Bench::new().await;
    let r = bench.run(&[step("drafter", "one"), json!("dies"), step("drafter", "two")]).await;
    let (reached, dying) = oneshot::channel();
    *bench.dies.reached.lock().unwrap() = Some(reached);
    let follow = bench.workflows.follow(bench.garden.roster().watch());
    let end = async {
        dying.await.unwrap();
        bench.garden.roster().remove(&runner());
    };

    let stopped = tokio::select! {
        (stopped, ()) = async { futures::join!(bench.workflows.resume(&bench.cx, &r), end) } => stopped,
        () = follow => panic!("the follow ended while the roster still told"),
    };

    assert!(matches!(stopped, Answer::Done(ref done) if done.fields().contains_key("stopped")), "{stopped:?}");
    assert_eq!(bench.starts(), ["one"]);
}

#[tokio::test]
async fn a_workflow_runs_only_as_a_session_and_only_from_a_script_with_a_literal_meta() {
    let bench = Bench::new().await;
    let person = bench.garden.wear_as(&scarf("runner"), Hand::Person).unwrap();

    let no_session = bench.workflows.run(&person, script(&[]), Value::Null).await.unwrap_err();
    let no_meta = bench.workflows.run(&bench.cx, Source::new("await agent({})").unwrap(), Value::Null).await.unwrap_err();

    assert_eq!((no_session.kind, no_meta.kind), (RefusalKind::Invalid, RefusalKind::Invalid));
    assert!(bench.starts().is_empty());
}

// traces: D33 keep "A workflow run is edited, resumed or stopped only by its own session or the person, and always runs as its own session, never as whoever resumed it."
#[tokio::test]
async fn a_run_is_edited_resumed_or_stopped_only_by_its_own_session_or_the_person_and_runs_as_its_own_session() {
    let bench = Bench::new().await;
    let r = bench.run(&[step("drafter", "one")]).await;
    let other = bench.garden.wear_as(&scarf("runner"), Hand::Session(SessionId::parse("other").unwrap())).unwrap();
    let person = bench.garden.wear_as(&scarf("runner"), Hand::Person).unwrap();

    let edited = bench.workflows.edit(&other.caller().who, &r, script(&[step("drafter", "taken")])).await;
    let stopped = bench.workflows.stop(&other.caller().who, &r);
    let resumed = bench.workflows.resume(&other, &r).await;

    for answer in [&edited, &stopped, &resumed] {
        assert!(matches!(answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied && refusal.why.contains(runner().as_str())), "{answer:?}");
    }
    assert!(bench.starts().is_empty());
    returned(&bench.workflows.resume(&person, &r).await);
    let by: Vec<Hand> = bench.garden.record().starts.into_iter().map(|start| start.by).collect();
    assert_eq!(by, vec![Hand::Session(runner())], "the person's resume ran as the run's own session");
}
