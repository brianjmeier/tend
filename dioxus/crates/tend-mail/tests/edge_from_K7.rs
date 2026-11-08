//! What the sessions module (D11) needs from mail across C5's `SessionLookup`, written by D11's
//! owner from D26's card and both owners' notes alone: an address is a session's id or its
//! callsign, read from the lookup when the mail is sent, never from a copy mail keeps; a session
//! that ended is `Gone` by either name, a name no session holds `Unknown` with the closest live ids;
//! the sender is named as the roster has it now; and delivered mail lands in the receiver's
//! conversation, never in a session's record or the state document (R-359).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tend_link::{Link, Links};
use tend_mail::{Mail, Message, STUCK};
use tend_programs::{
    BoxFuture, Capabilities, Credential, FakeProgram, Guidance, Hand, LaunchPlan, LaunchRefusal, McpServer, Program, ProgramName, Route, Running, SessionId,
};
use tend_sdk::RosterEntry;
use tend_sdk::testing::{FakeLookup, FakeRoster};
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{Answer, GardenId, RefusalKind, ScarfId, WorkState};
use tend_world::{FakeWorld, Files, MachineId};
use tokio::sync::watch;

/// A state writer of its own for each daemon that shares this world and keeps nothing across one.
async fn writer(w: &tend_world::World) -> Arc<tend_state::Writer> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = format!("/state-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    Arc::new(tend_state::Writer::open(std::path::Path::new(&dir), w).await.unwrap().0)
}

const ROOT: &str = "/conversations";

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        Box::pin(async { Err(LaunchRefusal::Missing("no switch in these tests".to_owned())) })
    }
}

fn id(text: &str) -> SessionId {
    SessionId::parse(text).unwrap()
}

/// A session as D11 lists it: on this machine, resting.
fn entry(session: &str, callsign: &str) -> RosterEntry {
    RosterEntry {
        id: id(session),
        callsign: callsign.to_owned(),
        scarf: ScarfId::parse("builder").unwrap(),
        garden: GardenId::parse("home").unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    }
}

/// One daemon: the roster D11 would fill, its conversations on the real D5, and mail over both.
struct Home {
    fw: FakeWorld,
    roster: FakeRoster,
    conversations: Conversations,
    mail: Mail,
    programs: BTreeMap<SessionId, Arc<FakeProgram>>,
    turns: BTreeMap<SessionId, Turns>,
    _links: watch::Sender<BTreeMap<MachineId, Arc<Link>>>,
}

impl Home {
    async fn new(entries: Vec<RosterEntry>) -> Home {
        Home::over(FakeRoster::new(entries)).await
    }

    async fn over(roster: FakeRoster) -> Home {
        let fw = FakeWorld::new();
        let conversations = Conversations::new(fw.world.clone(), ROOT, Arc::new(NoSwitch));
        let (links, read): (_, Links) = watch::channel(BTreeMap::new());
        let mail = Mail::new(Arc::new(FakeLookup::new(roster.clone())), conversations.clone(), read, writer(&fw.world).await, fw.world.clone());
        Home { fw, roster, conversations, mail, programs: BTreeMap::new(), turns: BTreeMap::new(), _links: links }
    }

    /// Starts the session's conversation here, as R2 does when D11 spawns it.
    async fn converse(&mut self, session: &str) {
        let name = ProgramName::parse("fake").unwrap();
        let program = Arc::new(FakeProgram::new(name.clone(), Capabilities::default(), self.fw.world.clone()));
        let plan = LaunchPlan {
            declared: Default::default(),
            cwd: PathBuf::from("/work"),
            folder: Path::new(ROOT).join(session),
            guidance: Guidance::tend(),
            skills: Vec::new(),
            route: Route { program: name, credential: Credential::Own, model: None, effort: None },
            mcp: McpServer { command: PathBuf::from("/opt/tend/helper"), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
            hook: None,
            resume: None,
        };
        let running = program.launch(plan).await.unwrap();
        self.turns.insert(id(session), self.conversations.start(id(session), running).await);
        self.programs.insert(id(session), program);
    }

    async fn send(&self, from: &str, to: &str, body: &str) -> Answer {
        self.mail.send(Hand::Session(id(from)), id(to), Message::new(body)).await
    }

    /// Every word the session's program was handed, once nothing is left to run.
    async fn heard(&self, session: &str) -> Vec<String> {
        settle().await;
        self.programs[&id(session)].deliveries().into_iter().map(|d| d.text).collect()
    }

    /// Every file in the world, with its bytes; none while nothing was ever written.
    async fn files(&self) -> BTreeMap<PathBuf, Vec<u8>> {
        let (mut found, mut folders) = (BTreeMap::new(), vec![PathBuf::from("/")]);
        while let Some(folder) = folders.pop() {
            let Ok(listed) = self.fw.files.list(&folder).await else { continue };
            for path in listed {
                match self.fw.files.list(&path).await {
                    Ok(_) => folders.push(path),
                    Err(_) => {
                        let bytes = self.fw.files.read(&path).await.unwrap();
                        found.insert(path, bytes.to_vec());
                    }
                }
            }
        }
        found
    }
}

/// Lets every task run until none has anything left to do without time passing.
async fn settle() {
    for _ in 0..1000 {
        tokio::task::yield_now().await;
    }
}

fn refused(answer: &Answer) -> &RefusalKind {
    match answer {
        Answer::Refused(refusal) => &refusal.kind,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

fn delivered(answer: &Answer) -> bool {
    !matches!(answer, Answer::Refused(_))
}

#[tokio::test]
async fn mail_addressed_to_a_callsign_reaches_the_session_that_wears_it() {
    let mut home = Home::new(vec![entry("s-1", "amber-otter"), entry("s-2", "brisk-heron")]).await;
    home.converse("s-1").await;
    home.converse("s-2").await;

    let answer = home.send("s-2", "amber-otter", "the tests pass on main").await;

    assert!(delivered(&answer), "{answer:?}");
    assert!(home.heard("s-1").await.iter().any(|words| words.contains("the tests pass on main")));
    assert!(home.heard("s-2").await.iter().all(|words| !words.contains("the tests pass on main")));
}

#[tokio::test]
async fn a_session_spawned_after_mail_started_is_reached_the_moment_the_roster_lists_it() {
    let mut home = Home::new(vec![entry("s-2", "brisk-heron")]).await;
    home.converse("s-2").await;

    home.roster.put(entry("s-7", "calm-finch"));
    home.converse("s-7").await;
    let by_id = home.send("s-2", "s-7", "first").await;
    let by_callsign = home.send("s-2", "calm-finch", "second").await;

    assert!(delivered(&by_id), "{by_id:?}");
    assert!(delivered(&by_callsign), "{by_callsign:?}");
    let heard = home.heard("s-7").await.join("\n");
    assert!(heard.contains("first") && heard.contains("second"), "{heard}");
}

#[tokio::test]
async fn a_session_that_ends_while_mail_runs_is_refused_gone_by_its_id_and_by_its_callsign() {
    let mut home = Home::new(vec![entry("s-1", "amber-otter"), entry("s-2", "brisk-heron")]).await;
    home.converse("s-1").await;
    home.converse("s-2").await;
    assert!(delivered(&home.send("s-2", "s-1", "before it ends").await));

    home.roster.remove(&id("s-1"));

    assert_eq!(refused(&home.send("s-2", "s-1", "after it ended").await), &RefusalKind::Gone);
    assert_eq!(refused(&home.send("s-2", "amber-otter", "after it ended").await), &RefusalKind::Gone);
    assert!(home.heard("s-1").await.iter().all(|words| !words.contains("after it ended")));
}

#[tokio::test]
async fn a_session_that_ended_before_mail_started_is_gone_while_a_name_never_held_is_unknown() {
    let roster = FakeRoster::new(vec![entry("s-1", "amber-otter"), entry("s-2", "brisk-heron")]);
    roster.remove(&id("s-1"));
    let mut home = Home::over(roster).await;
    home.converse("s-2").await;

    assert_eq!(refused(&home.send("s-2", "amber-otter", "hello").await), &RefusalKind::Gone);
    assert!(matches!(refused(&home.send("s-2", "dusky-wren", "hello").await), RefusalKind::Unknown { .. }));
}

#[tokio::test]
async fn a_truncated_id_is_unknown_naming_the_closest_live_ids_the_same_way_every_time() {
    let mut home = Home::new(vec![
        entry("s-abc1", "amber-otter"),
        entry("s-abd2", "brisk-heron"),
        entry("s-xyz3", "calm-finch"),
        entry("s-qrs4", "dusky-wren"),
        entry("s-tuv5", "eager-lark"),
    ])
    .await;
    home.converse("s-xyz3").await;

    let answers: Vec<Answer> = futures::future::join_all((0..50).map(|_| home.send("s-xyz3", "s-ab", "hello"))).await;

    let RefusalKind::Unknown { closest } = refused(&answers[0]) else { panic!("{:?}", answers[0]) };
    assert!(closest.len() <= 3, "{closest:?}");
    let mut nearest = closest.iter().take(2).cloned().collect::<Vec<_>>();
    nearest.sort();
    assert_eq!(nearest, vec!["s-abc1".to_owned(), "s-abd2".to_owned()]);
    assert!(answers.iter().all(|answer| answer == &answers[0]));
}

#[tokio::test]
async fn mail_names_its_sender_by_the_callsign_the_roster_gives_it_when_the_mail_is_sent() {
    let mut home = Home::new(vec![entry("s-1", "amber-otter"), entry("s-2", "brisk-heron")]).await;
    home.converse("s-1").await;
    home.converse("s-2").await;

    home.roster.put(entry("s-2", "quiet-crane"));
    let answer = home.send("s-2", "s-1", "renamed and still here").await;

    assert!(delivered(&answer), "{answer:?}");
    let heard = home.heard("s-1").await.into_iter().find(|words| words.contains("renamed and still here")).unwrap();
    assert!(heard.contains("quiet-crane"), "{heard}");
    assert!(!heard.contains("brisk-heron"), "{heard}");
}

#[tokio::test]
async fn delivered_mail_is_written_only_inside_the_conversations_never_beside_them() {
    let mut home = Home::new(vec![entry("s-1", "amber-otter"), entry("s-2", "brisk-heron")]).await;
    home.converse("s-1").await;
    home.converse("s-2").await;
    let before = home.files().await;

    let short = home.send("s-2", "s-1", "a short note").await;
    let long_body = "a long report line\n".repeat(2048);
    let long = home.send("s-2", "amber-otter", &long_body).await;
    home.heard("s-1").await;

    assert!(delivered(&short) && delivered(&long), "{short:?} {long:?}");
    let after = home.files().await;
    let written: Vec<&PathBuf> = after.iter().filter(|(path, bytes)| before.get(*path) != Some(*bytes)).map(|(path, _)| path).collect();
    assert!(!written.is_empty());
    let outside: Vec<&&PathBuf> = written.iter().filter(|path| !path.starts_with(Path::new(ROOT).join("s-1"))).collect();
    assert!(outside.is_empty(), "mail wrote outside the receiver's conversation: {outside:?}");
}

#[tokio::test]
async fn a_sender_whose_held_mail_went_with_a_session_that_ended_is_never_told_it_still_waits() {
    let mut home = Home::new(vec![entry("s-1", "amber-otter"), entry("s-2", "brisk-heron")]).await;
    home.converse("s-1").await;
    home.converse("s-2").await;
    home.turns[&id("s-1")].stop(Hand::Person).await;
    let held = home.send("s-2", "s-1", "the plan is ready").await;
    assert!(matches!(held, Answer::Queued(_)), "{held:?}");

    settle().await;

    home.roster.remove(&id("s-1"));
    home.fw.clock.advance(STUCK * 2);

    let told: Vec<String> = home.heard("s-2").await.into_iter().filter(|words| words.contains("s-1")).collect();
    assert!(told.iter().all(|words| !words.contains("still waits")), "s-1 has ended, yet its sender heard: {told:?}");
}

#[tokio::test]
async fn mail_waiting_on_a_revive_that_brings_back_no_conversation_here_is_never_lost_without_a_word_to_its_sender() {
    let mut home = Home::new(vec![RosterEntry { state: WorkState::StoppedByDaemon, ..entry("s-1", "amber-otter") }, entry("s-2", "brisk-heron")]).await;
    home.converse("s-2").await;
    let waiting = home.send("s-2", "s-1", "the plan is ready").await;
    assert!(matches!(waiting, Answer::Queued(_)), "{waiting:?}");
    settle().await;

    home.roster.put(entry("s-1", "amber-otter"));
    settle().await;
    home.fw.clock.advance(STUCK * 2);

    let told: Vec<String> = home.heard("s-2").await.into_iter().filter(|words| words.contains("s-1")).collect();
    assert_eq!(told.len(), 1, "mail answered Queued that never reaches s-1 is told to its sender once: {told:?}");
}

// traces: D26 keep "Mail parked for a session the daemon stopped is kept in that session's folder until it is delivered"
#[tokio::test]
async fn mail_parked_for_a_revive_survives_a_daemon_that_dies_before_it_and_goes_once() {
    let stopped = || RosterEntry { state: WorkState::StoppedByDaemon, ..entry("s-1", "amber-otter") };
    let mut before = Home::new(vec![stopped(), entry("s-2", "brisk-heron")]).await;
    before.converse("s-2").await;
    let waiting = before.send("s-2", "s-1", "the plan is ready").await;
    assert!(matches!(waiting, Answer::Queued(_)), "{waiting:?}");
    settle().await;

    let conversations = Conversations::new(before.fw.world.clone(), ROOT, Arc::new(NoSwitch));
    let roster = FakeRoster::new(vec![stopped(), entry("s-2", "brisk-heron")]);
    let (_links, read): (_, Links) = watch::channel(BTreeMap::new());
    let _mail = Mail::new(Arc::new(FakeLookup::new(roster.clone())), conversations.clone(), read, writer(&before.fw.world).await, before.fw.world.clone());
    settle().await;
    let mut after = Home { fw: before.fw, roster: roster.clone(), conversations, mail: _mail, programs: BTreeMap::new(), turns: BTreeMap::new(), _links };
    after.converse("s-1").await;

    roster.put(entry("s-1", "amber-otter"));
    settle().await;

    assert_eq!(
        after.heard("s-1").await.iter().filter(|words| words.contains("the plan is ready")).count(),
        1,
        "the next daemon lost the parked mail, or sent it twice"
    );
    settle().await;
    let left = after.fw.world.files.read(&Path::new(ROOT).join("s-1").join("parked.words")).await;
    assert!(left.is_err(), "mail delivered is still kept as parked");
}
