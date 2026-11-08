//! K8's edge into D26: what D32 (boot, whose revive D34's handover drives) needs of mail. Every
//! handover restarts every agent, and callers reach the new daemon before its revive is done, so mail
//! meets sessions the daemon stopped and has not revived yet, conversations a new daemon loads from
//! the rows the old one wrote, sessions that ended before this daemon started, and home mail sent
//! once more under the same key across the swap. Written from the cards and K6's ledger alone.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::str::FromStr;
use std::sync::Arc;

use serde_json::json;
use tend_link::Links;
use tend_mail::{Mail, Message};
use tend_programs::{
    BoxFuture, Capabilities, Credential, FakeProgram, Guidance, LaunchPlan, LaunchRefusal, McpServer, Program, ProgramName, Route, Running, Step,
};
use tend_sdk::testing::{FakeLookup, FakeRoster};
use tend_sdk::{Answer, Hand, MachineId, RefusalKind, RosterEntry, SessionId, WorkState};
use tend_turns::{Conversations, Cursor, Launcher, Turns};
use tend_world::{FakeWorld, Script};

/// A state writer of its own for each daemon that shares this world and keeps nothing across one.
async fn writer(w: &tend_world::World) -> Arc<tend_state::Writer> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = format!("/state-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    Arc::new(tend_state::Writer::open(std::path::Path::new(&dir), w).await.unwrap().0)
}

const HELPER: &str = "/opt/tend/helper";
const ROOT: &str = "/conversations";

fn id<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().expect("a test id")
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        Box::pin(async { Err(LaunchRefusal::Missing("no switch across this edge".to_owned())) })
    }
}

fn entry(session: &str, state: WorkState) -> RosterEntry {
    RosterEntry {
        id: id(session),
        callsign: format!("{session}-sign"),
        scarf: id("builder"),
        garden: id("g1"),
        host: MachineId::parse("mac").expect("a machine"),
        worktree: None,
        state,
        parent: None,
    }
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/tend/conversations/session"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route { program: ProgramName::parse("fake").unwrap(), credential: Credential::Own, model: None, effort: None },
        mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: None,
        resume: None,
    }
}

/// One daemon's side of the edge: its conversations over the shared folder, and the mail D32's
/// daemon builds with them.
struct Daemon {
    conversations: Conversations,
    mail: Mail,
    /// Kept so the links stay open for as long as the daemon runs.
    _links: tokio::sync::watch::Sender<BTreeMap<MachineId, Arc<tend_link::Link>>>,
}

async fn daemon(fw: &FakeWorld, roster: &FakeRoster) -> Daemon {
    let conversations = Conversations::new(fw.world.clone(), ROOT, Arc::new(NoSwitch));
    let (links, linked): (_, Links) = tokio::sync::watch::channel(BTreeMap::new());
    let mail = Mail::new(Arc::new(FakeLookup::new(roster.clone())), conversations.clone(), linked, writer(&fw.world).await, fw.world.clone());
    Daemon { conversations, mail, _links: links }
}

/// Launches a fresh program for `session` and starts its conversation, as D32's revive does.
async fn revive(fw: &FakeWorld, d: &Daemon, session: &str) -> (Arc<FakeProgram>, Turns) {
    let program = Arc::new(FakeProgram::new(ProgramName::parse("fake").unwrap(), Capabilities::default(), fw.world.clone()));
    program.play(vec![Step::Say("noted".to_owned())]);
    let running = program.launch(plan()).await.unwrap();
    let turns = d.conversations.start(id(session), running).await;
    (program, turns)
}

fn world() -> FakeWorld {
    let fw = FakeWorld::new();
    fw.processes.script(HELPER, Script::Runs);
    fw
}

/// How many of the words `program` was handed carry `body`.
fn carried(program: &FakeProgram, body: &str) -> usize {
    program.deliveries().iter().filter(|d| d.text.contains(body)).count()
}

/// Lets every task run until `done` holds, without any time passing on the world's clock.
async fn settled(done: impl Fn() -> bool) -> bool {
    for _ in 0..2000 {
        if done() {
            return true;
        }
        tokio::task::yield_now().await;
    }
    done()
}

#[tokio::test]
async fn mail_to_a_session_the_daemon_stopped_and_has_not_revived_waits_and_reaches_it_once_revived() {
    let fw = world();
    let roster = FakeRoster::new(vec![entry("s-1", WorkState::Idle), entry("s-2", WorkState::StoppedByDaemon)]);
    let d = daemon(&fw, &roster).await;

    let answer = d.mail.send(Hand::Session(id("s-1")), id("s-2"), Message::new("after the swap")).await;
    assert!(matches!(answer, Answer::Queued(_)), "mail to a session waiting on its revive waits quietly (KI-2), got {answer:?}");

    let (program, _turns) = revive(&fw, &d, "s-2").await;
    roster.put(entry("s-2", WorkState::Idle));

    assert!(settled(|| carried(&program, "after the swap") > 0).await, "the revived session gets the mail that waited for it");
    assert!(!settled(|| carried(&program, "after the swap") > 1).await, "the mail that waited is delivered once");
}

#[tokio::test]
async fn mail_delivered_before_a_handover_is_in_the_conversation_the_new_daemon_loads() {
    let fw = world();
    let roster = FakeRoster::new(vec![entry("s-1", WorkState::Idle), entry("s-2", WorkState::Idle)]);
    let old = daemon(&fw, &roster).await;
    let (program, turns) = revive(&fw, &old, "s-2").await;

    let answer = old.mail.send(Hand::Session(id("s-1")), id("s-2"), Message::new("kept in the rows")).await;
    assert!(matches!(answer, Answer::Done(_)), "mail to a ready session is delivered, got {answer:?}");
    let in_rows = |turns: &Turns| turns.page(Cursor::Recent).rows.iter().any(|row| format!("{row:?}").contains("kept in the rows"));
    assert!(settled(|| carried(&program, "kept in the rows") == 1 && in_rows(&turns)).await);

    let new = daemon(&fw, &roster).await;
    let (_program, revived) = revive(&fw, &new, "s-2").await;

    assert!(in_rows(&revived), "the new daemon reads the mail from the receiving session's own conversation");
}

#[tokio::test]
async fn mail_to_a_session_that_ended_before_this_daemon_started_is_refused_gone_by_the_new_daemon() {
    let fw = world();
    let roster = FakeRoster::new(vec![entry("s-1", WorkState::Idle), entry("s-9", WorkState::Idle)]);
    roster.remove(&id("s-9"));
    let new = daemon(&fw, &roster).await;

    let answer = new.mail.send(Hand::Session(id("s-1")), id("s-9"), Message::new("too late")).await;

    assert!(matches!(&answer, Answer::Refused(r) if r.kind == RefusalKind::Gone), "an ended session is Gone, never Unknown, got {answer:?}");
}

#[tokio::test]
async fn home_mail_the_old_daemon_delivered_is_not_delivered_again_when_its_key_reaches_the_new_one() {
    let fw = world();
    let roster = FakeRoster::new(vec![entry("s-1", WorkState::Idle), entry("s-2", WorkState::Idle)]);
    let words = json!({ "to": "s-2", "words": "once across the swap", "key": "k-1" });
    let old = daemon(&fw, &roster).await;
    let (before, _old_turns) = revive(&fw, &old, "s-2").await;

    let first = old.mail.deliver(Hand::Machine("laptop".to_owned()), words.clone()).await;
    assert!(!matches!(first, Answer::Refused(_)), "the far end delivers home mail to a session it hosts, got {first:?}");
    assert!(settled(|| carried(&before, "once across the swap") == 1).await);

    let new = daemon(&fw, &roster).await;
    let (after, _new_turns) = revive(&fw, &new, "s-2").await;
    let again = new.mail.deliver(Hand::Machine("laptop".to_owned()), words).await;

    assert!(!matches!(again, Answer::Refused(_)), "a key sent once more is answered, never refused, got {again:?}");
    assert!(!settled(|| carried(&after, "once across the swap") > 0).await, "no mail is delivered twice, across a handover too (KI-2)");
}
