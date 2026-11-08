#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K7's edge D11 -> D27: what asks read from D11 through C5's `SessionLookup`. D11's `end` takes a
//! session off the roster at once and frees only what its record holds; a session's asks are D27's
//! to settle. The tree D11 keeps (a child under the session that started it) gives no one a say
//! over another session's ask. Sessions come from C5's `FakeLookup` (D11's stand-in), answers go into
//! the real D5 driven by `FakeProgram`, on a manual clock.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use tend_asks::{AnswerBody, Asks, OpenAsk, UNDO};
use tend_programs::{
    BoxFuture, Capabilities, Credential, FakeProgram, Guidance, LaunchPlan, LaunchRefusal, McpServer, Program, ProgramName, Route, Running, SessionId,
};
use tend_sdk::testing::{FakeLookup, FakeRoster};
use tend_sdk::world::{Clock, FakeWorld, MachineId};
use tend_sdk::{RosterEntry, SessionLookup};
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{Answer, Ask, AskId, AskOption, Asker, GardenId, Hand, Question, Refusal, RefusalKind, ScarfId, TendyId, Wait, WorkState};
use tokio::sync::{mpsc, watch};

async fn writer(w: &tend_sdk::World) -> Arc<tend_state::Writer> {
    Arc::new(tend_state::Writer::open(std::path::Path::new("/state"), w).await.unwrap().0)
}

/// Raises `ask` as the hand its `from` names, as R2 hands on its caller.
async fn raised(asks: &Asks, ask: Ask) -> AskId {
    let by = match &ask.from {
        Asker::Session(s) => Hand::Session(s.clone()),
        Asker::Tendy(t) => Hand::Tendy(t.clone()),
    };
    asks.raise(&by, ask).await.unwrap()
}

fn id(text: &str) -> SessionId {
    SessionId::parse(text).unwrap()
}

fn ask_id(text: &str) -> AskId {
    AskId::parse(text).unwrap()
}

async fn settle() {
    for _ in 0..1000 {
        tokio::task::yield_now().await;
    }
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch on this edge".to_owned())) }.boxed()
    }
}

fn plan() -> LaunchPlan {
    let route = Route { program: ProgramName::parse("claude-code").unwrap(), credential: Credential::Own, model: None, effort: None };
    LaunchPlan {
        declared: Default::default(),
        cwd: "/work".into(),
        folder: "/tend/conversations/session".into(),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route,
        mcp: McpServer { command: "/bundle/tend-helper".into(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: None,
        resume: None,
    }
}

struct Daemon {
    fake: FakeWorld,
    program: FakeProgram,
    roster: FakeRoster,
    conversations: Conversations,
    _tendies: mpsc::UnboundedReceiver<(TendyId, tend_wire::next::Answered)>,
    asks: Asks,
    turns: std::sync::Mutex<Vec<Turns>>,
}

impl Daemon {
    async fn new() -> Daemon {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let roster = FakeRoster::new(Vec::new());
        let conversations = Conversations::new(world.clone(), "/data/conversations", Arc::new(NoSwitch));
        let sessions: Arc<dyn SessionLookup> = Arc::new(FakeLookup::new(roster.clone()));
        let (_links, read) = watch::channel(BTreeMap::new());
        let (tell, tendies) = mpsc::unbounded_channel();
        let asks = Asks::new(sessions, conversations.clone(), read, tell, writer(&world).await, world.clone());
        let program = FakeProgram::new(ProgramName::parse("claude-code").unwrap(), Capabilities::default(), world);
        Daemon { fake, program, roster, conversations, _tendies: tendies, asks, turns: Default::default() }
    }

    /// D11's spawn: the session is on the roster, under `parent` when a session started it, its
    /// program running and resting.
    async fn spawn(&self, s: &str, parent: Option<&SessionId>) -> SessionId {
        self.roster.put(RosterEntry {
            id: id(s),
            callsign: format!("{}-wren", s.trim_start_matches("s-")),
            scarf: ScarfId::parse("builder").unwrap(),
            garden: GardenId::parse("home").unwrap(),
            host: MachineId::parse("home").unwrap(),
            worktree: None,
            state: WorkState::Idle,
            parent: parent.cloned(),
        });
        let running = self.program.launch(plan()).await.unwrap();
        let turns = self.conversations.start(id(s), running).await;
        self.turns.lock().unwrap().push(turns);
        settle().await;
        id(s)
    }

    /// D11's `end`: the roster lists the session no more and `ended` answers true for it.
    async fn end(&self, s: &SessionId) {
        self.roster.remove(s);
        settle().await;
    }

    async fn raise(&self, ask: &str, from: &SessionId) -> AskId {
        let now = self.fake.clock.wall();
        let option = |label: &str| AskOption { label: label.to_owned(), consequence: "none".to_owned(), lean: false, whole: None };
        raised(
            &self.asks,
            Ask {
                id: ask_id(ask),
                from: Asker::Session(from.clone()),
                context: "choosing where the cache lives".to_owned(),
                questions: vec![Question { question: "Where does the cache live?".to_owned(), options: vec![option("Memory"), option("Disk")] }],
                wait: Wait::Blocks,
                raised_at: now,
                answer_by: now.checked_add(Duration::from_secs(3600)).unwrap(),
                field: Default::default(),
            },
        )
        .await
    }

    async fn answer(&self, ask: &AskId, value: &str, by: Hand) -> Answer {
        let answer = self.asks.answer(ask, AnswerBody { values: vec![value.to_owned()] }, by).await;
        settle().await;
        answer
    }

    async fn open_here(&self) -> Vec<AskId> {
        self.asks
            .open()
            .await
            .into_iter()
            .filter_map(|open| match open {
                OpenAsk::Here(ask) => Some(ask.id),
                _ => None,
            })
            .collect()
    }

    fn handed(&self, words: &str) -> usize {
        self.program.deliveries().iter().filter(|d| d.text.contains(words)).count()
    }
}

fn refused(answer: &Answer) -> Option<&Refusal> {
    match answer {
        Answer::Refused(refusal) => Some(refusal),
        _ => None,
    }
}

#[tokio::test]
async fn an_ask_whose_session_d11_ends_leaves_the_open_asks_at_once() {
    let d = Daemon::new().await;
    let asker = d.spawn("s-asker", None).await;
    let other = d.spawn("s-other", None).await;
    let gone = d.raise("a-gone", &asker).await;
    let kept = d.raise("a-kept", &other).await;
    assert_eq!(d.open_here().await, vec![gone.clone(), kept.clone()]);

    d.end(&asker).await;

    assert_eq!(d.open_here().await, vec![kept.clone()]);
    assert_eq!(d.asks.here().into_iter().map(|ask| ask.id).collect::<Vec<_>>(), vec![kept]);
}

#[tokio::test]
async fn a_press_on_an_ask_whose_asker_d11_has_ended_is_refused_gone_naming_it_and_reaches_no_one() {
    let d = Daemon::new().await;
    let asker = d.spawn("s-asker", None).await;
    let ask = d.raise("a-cache", &asker).await;
    d.end(&asker).await;

    let answer = d.answer(&ask, "Disk", Hand::Person).await;
    d.fake.clock.advance(UNDO * 2);
    settle().await;

    let refusal = refused(&answer).expect("refused");
    assert_eq!(refusal.kind, RefusalKind::Gone);
    assert!(refusal.why.contains(asker.as_str()), "{}", refusal.why);
    assert_eq!(d.handed("Disk"), 0);
}

#[tokio::test]
async fn an_ask_a_session_raises_after_d11_ended_it_is_never_open() {
    let d = Daemon::new().await;
    let asker = d.spawn("s-asker", None).await;
    d.end(&asker).await;

    d.raise("a-late", &asker).await;

    assert!(d.open_here().await.is_empty());
    assert!(d.asks.here().is_empty());
}

#[tokio::test]
async fn the_session_that_started_a_child_cannot_withdraw_the_childs_ask_and_the_child_can() {
    let d = Daemon::new().await;
    let parent = d.spawn("s-parent", None).await;
    let child = d.spawn("s-child", Some(&parent)).await;
    let ask = d.raise("a-child", &child).await;

    let by_parent = d.asks.withdraw(&ask, "no longer needed".to_owned(), &Hand::Session(parent.clone())).await;
    assert_eq!(refused(&by_parent).map(|r| &r.kind), Some(&RefusalKind::Denied));
    assert_eq!(d.open_here().await, vec![ask.clone()]);

    let by_child = d.asks.withdraw(&ask, "no longer needed".to_owned(), &Hand::Session(child.clone())).await;
    assert!(refused(&by_child).is_none(), "{by_child:?}");
    assert!(d.open_here().await.is_empty());
}

#[tokio::test]
async fn an_ask_of_a_session_with_a_live_child_stays_open_when_the_child_ends() {
    let d = Daemon::new().await;
    let parent = d.spawn("s-parent", None).await;
    let child = d.spawn("s-child", Some(&parent)).await;
    let ask = d.raise("a-parent", &parent).await;

    d.end(&child).await;
    let answer = d.answer(&ask, "Memory", Hand::Person).await;
    d.fake.clock.advance(UNDO * 2);
    settle().await;

    assert!(refused(&answer).is_none(), "{answer:?}");
    assert_eq!(d.handed("Memory"), 1);
}
