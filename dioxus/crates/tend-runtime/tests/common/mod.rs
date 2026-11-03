//! What every runtime test builds: a runtime over a fake world, fake admission, a fake gate, a
//! fake roster, repository and verbs, and the log lines it wrote.
#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use std::fmt::Debug;
use std::future::Future;
use std::str::FromStr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::task::Poll;

use futures::FutureExt;
use futures::future::{poll_fn, ready};
use serde_json::{Value, json};
use tend_repo::FakeRepo;
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeAdmit, FakeJudge, FakeLookup, FakeRoster, FakeVerbs, FakeWords, FakeWorld, fixture};
use tend_sdk::{Admit, Answer, Caller, Done, Hand, Judge, Refusal, RefusalKind, Rule, Scarf, ScarfId, Tool, Toolset, Verdict};

/// A state writer of its own, on the fake files, for a runtime that keeps nothing across a daemon.
fn state(w: &tend_sdk::World) -> Arc<tend_state::Writer> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = format!("/state-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    Arc::new(futures::executor::block_on(tend_state::Writer::open(std::path::Path::new(&dir), w)).unwrap().0)
}

pub fn id<T: FromStr<Err = E>, E: Debug>(text: &str) -> T {
    text.parse().unwrap()
}

/// A session wearing `scarf` in the one garden every test uses.
pub fn caller(session: &str, scarf: &str) -> Caller {
    Caller { who: Hand::Session(id(session)), scarf: id(scarf), garden: id("garden") }
}

pub fn allow() -> Verdict {
    Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Person, words: None }
}

pub fn done(field: &str, value: Value) -> Answer {
    Answer::Done(Done::new(field, value))
}

pub fn refusal(answer: &Answer) -> &Refusal {
    match answer {
        Answer::Refused(refusal) => refusal,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

pub fn kind(answer: &Answer) -> &RefusalKind {
    &refusal(answer).kind
}

/// A tool that counts the calls that reached it and answers each with its count.
pub fn counted(name: &str) -> (Arc<dyn Tool>, Arc<AtomicUsize>) {
    let reached = Arc::new(AtomicUsize::new(0));
    let counts = reached.clone();
    let tool = fixture::tool(name, move |_, _| ready(done("count", json!(counts.fetch_add(1, Ordering::SeqCst) + 1))).boxed());
    (tool, reached)
}

pub fn scarf(name: &str, tools: &[&str], rules: Vec<Arc<dyn Rule>>) -> Scarf {
    fixture::scarf(name, tools, rules)
}

pub struct Bed {
    pub fake: FakeWorld,
    pub admit: Arc<FakeAdmit>,
    pub judge: Arc<FakeJudge>,
    pub roster: FakeRoster,
    pub repo: FakeRepo,
    pub verbs: Arc<FakeVerbs>,
    pub words: Arc<FakeWords>,
    pub runtime: Runtime,
}

/// The ports a runtime takes, over `admit`, `judge`, an empty roster, a repository serving
/// nothing yet, verbs that answer `verbs` and what each session was told, as `words` has it.
pub fn ports(admit: Arc<dyn Admit>, judge: Arc<dyn Judge>, roster: &FakeRoster, repo: &FakeRepo, verbs: Arc<FakeVerbs>, words: Arc<FakeWords>) -> Ports {
    Ports { admit, judge, sessions: Arc::new(FakeLookup::new(roster.clone())), repo: Arc::new(repo.clone()), verbs, words }
}

/// A runtime over a fake world, admitting every call and judging each with `judge`; every verb
/// it hands on is answered `done`.
pub fn bed(tools: Vec<Arc<dyn Tool>>, scarves: Vec<Scarf>, judge: FakeJudge) -> Bed {
    bed_of(vec![fixture::toolset(tools)], scarves, None, judge)
}

/// A runtime as `bed` builds one, over `toolsets`, with `judging` answering judge events.
pub fn bed_of(toolsets: Vec<Toolset>, scarves: Vec<Scarf>, judging: Option<ScarfId>, judge: FakeJudge) -> Bed {
    let fake = FakeWorld::new();
    let admit = Arc::new(FakeAdmit::default());
    let judge = Arc::new(judge);
    let (roster, repo) = (FakeRoster::new(Vec::new()), FakeRepo::default());
    let verbs = Arc::new(FakeVerbs::answering(done("acted", json!(true))));
    let words = Arc::new(FakeWords::new(roster.clone()));
    let ports = ports(admit.clone(), judge.clone(), &roster, &repo, verbs.clone(), words.clone());
    let runtime = Runtime::new(fake.world.clone(), ToolTable::new(toolsets), RuleTable::new(scarves, judging).unwrap(), ports, state(&fake.world));
    Bed { fake, admit, judge, roster, repo, verbs, words, runtime }
}

/// Where a test's log lines go.
#[derive(Clone, Default)]
struct Kept(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Kept {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Runs `test` with a subscriber that keeps every log line, and answers its value and the lines.
pub fn logged<T>(test: impl FnOnce() -> T) -> (T, Vec<String>) {
    let kept = Kept::default();
    let writer = kept.clone();
    let subscriber = tracing_subscriber::fmt().with_writer(move || writer.clone()).with_ansi(false).without_time().with_target(false).finish();
    let value = tracing::subscriber::with_default(subscriber, test);
    let text = String::from_utf8(kept.0.lock().unwrap().clone()).unwrap();
    (value, text.lines().map(|line| line.trim().to_owned()).collect())
}

/// The lines at `level` (`WARN`, `ERROR`) that contain `words`.
pub fn lines<'a>(logs: &'a [String], level: &str, words: &str) -> Vec<&'a String> {
    logs.iter().filter(|line| line.starts_with(level) && line.contains(words)).collect()
}

/// Lets every other future in a `join` run once.
pub async fn yield_now() {
    let mut yielded = false;
    poll_fn(|cx| {
        if yielded {
            Poll::Ready(())
        } else {
            yielded = true;
            cx.waker().wake_by_ref();
            Poll::Pending
        }
    })
    .await;
}

pub fn run<T>(test: impl Future<Output = T>) -> T {
    futures::executor::block_on(test)
}

/// Hands the runtime Home's choice as on, so a rule's calls run whatever they do; keep the answer.
#[allow(dead_code)]
pub fn automations_on(bed: &Bed) -> tokio::sync::watch::Sender<bool> {
    let (turn, on) = tokio::sync::watch::channel(true);
    bed.runtime.automate(on);
    turn
}
