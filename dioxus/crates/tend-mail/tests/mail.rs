#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Mail through the real D5 driven by `FakeProgram`, home mail over `FakePipe` links, and sessions
//! from C5's `FakeLookup`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::stream::{self, BoxStream, StreamExt};
use serde_json::{Value, json};
use tend_link::{FakePipe, Frame, Link, LinkFault, Links, Request, Revision, Served, serve};
use tend_mail::{COLLECT, COLLECT_EVERY, DELIVER, Mail, Message, STUCK};
use tend_programs::{
    BoxFuture, Capabilities, Credential, FakeProgram, Guidance, Hand, Hook, LaunchPlan, LaunchRefusal, McpServer, Program, ProgramName, Route, Running,
    SessionId, Step,
};
use tend_sdk::testing::{FakeLookup, FakeRoster};
use tend_sdk::{RosterEntry, SessionLookup};
use tend_turns::{Conversations, Cursor, Launcher, Turns};
use tend_wire::r#gen::types::ConversationPart;
use tend_wire::next::{Answer, GardenId, MachineReason, Refusal, RefusalKind, ScarfId, WorkState};
use tend_world::{FakeWorld, Files, MachineId, Script};
use tokio::sync::watch;

/// A state writer of its own for each daemon that shares this world and keeps nothing across one.
async fn writer(w: &tend_world::World) -> Arc<tend_state::Writer> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = format!("/state-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    Arc::new(tend_state::Writer::open(std::path::Path::new(&dir), w).await.unwrap().0)
}

const ROOT: &str = "/data/conversations";
const HOOK: &str = "/bundle/tend-helper";
const LAUNCH: &str = "/tend/conversations/session";

fn id(text: &str) -> SessionId {
    SessionId::parse(text).unwrap()
}

fn machine(name: &str) -> MachineId {
    MachineId::parse(name).unwrap()
}

/// Lets every task run until it waits on something outside it.
async fn settle() {
    for _ in 0..1000 {
        tokio::task::yield_now().await;
    }
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch in these tests".to_owned())) }.boxed()
    }
}

fn plan(hook: bool) -> LaunchPlan {
    let route = Route { program: ProgramName::parse("claude-code").unwrap(), credential: Credential::Own, model: None, effort: None };
    LaunchPlan {
        declared: Default::default(),
        cwd: "/work".into(),
        folder: LAUNCH.into(),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route,
        mcp: McpServer { command: HOOK.into(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: hook.then(|| Hook { command: HOOK.into(), args: vec!["hook".to_owned()], env: BTreeMap::new() }),
        resume: None,
    }
}

/// One daemon: its world, its programs' conversations, the roster it reads and its mail.
struct Daemon {
    name: MachineId,
    fake: FakeWorld,
    program: FakeProgram,
    gated: FakeProgram,
    roster: FakeRoster,
    conversations: Conversations,
    turns: Mutex<BTreeMap<SessionId, Turns>>,
    mail: Arc<Mail>,
}

impl Daemon {
    async fn new(name: &str, roster: FakeRoster, links: Links) -> Daemon {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let conversations = Conversations::new(world.clone(), ROOT, Arc::new(NoSwitch));
        let sessions: Arc<dyn SessionLookup> = Arc::new(FakeLookup::new(roster.clone()));
        let mail = Arc::new(Mail::new(sessions, conversations.clone(), links, writer(&world).await, world.clone()));
        let name_of = ProgramName::parse("claude-code").unwrap();
        let program = FakeProgram::new(name_of.clone(), Capabilities::default(), world.clone());
        let gated = FakeProgram::new(name_of, Capabilities { blocking_hook: true, ..Capabilities::default() }, world);
        Daemon { name: machine(name), fake, program, gated, roster, conversations, turns: Mutex::default(), mail }
    }

    async fn alone(name: &str) -> Daemon {
        Daemon::new(name, FakeRoster::new(Vec::new()), watch::channel(BTreeMap::new()).1).await
    }

    fn entry(&self, s: &str, callsign: &str, host: &MachineId) -> RosterEntry {
        RosterEntry {
            id: id(s),
            callsign: callsign.to_owned(),
            scarf: ScarfId::parse("builder").unwrap(),
            garden: GardenId::parse("home").unwrap(),
            host: host.clone(),
            worktree: None,
            state: WorkState::Idle,
            parent: None,
        }
    }

    /// A session on this machine, its program running and resting.
    async fn session(&self, s: &str, callsign: &str) -> SessionId {
        self.start(s, callsign, &self.program, false).await
    }

    /// A session whose program's own commands wait on its hook, which holds every one.
    async fn gated_session(&self, s: &str, callsign: &str) -> SessionId {
        self.fake.processes.script(HOOK, Script::Runs);
        self.start(s, callsign, &self.gated, true).await
    }

    async fn start(&self, s: &str, callsign: &str, program: &FakeProgram, hook: bool) -> SessionId {
        self.roster.put(self.entry(s, callsign, &self.name));
        let running = program.launch(plan(hook)).await.unwrap();
        let turns = self.conversations.start(id(s), running).await;
        self.turns.lock().unwrap().insert(id(s), turns);
        settle().await;
        id(s)
    }

    fn turns(&self, s: &SessionId) -> Turns {
        self.turns.lock().unwrap()[s].clone()
    }

    /// The text of every row of the session's conversation.
    fn rows(&self, s: &SessionId) -> Vec<String> {
        let page = self.turns(s).page(Cursor::Recent);
        page.rows
            .iter()
            .map(|row| match &row.item.parts[0] {
                ConversationPart::Text { text } | ConversationPart::Note { text, .. } => text.clone(),
                other => format!("{other:?}"),
            })
            .collect()
    }

    fn mentions(&self, s: &SessionId, words: &str) -> usize {
        self.rows(s).iter().filter(|row| row.contains(words)).count()
    }

    /// How many times the machine's programs were handed words that say `words`.
    fn handed(&self, words: &str) -> usize {
        self.program.deliveries().iter().chain(&self.gated.deliveries()).filter(|d| d.text.contains(words)).count()
    }

    async fn pass(&self, by: Duration) {
        self.fake.clock.advance(by);
        settle().await;
    }

    /// Every file this daemon's world holds.
    async fn files(&self) -> Vec<PathBuf> {
        let (mut found, mut folders) = (Vec::new(), vec![PathBuf::from("/")]);
        while let Some(folder) = folders.pop() {
            for path in self.fake.files.list(&folder).await.unwrap_or_default() {
                match self.fake.files.read(&path).await {
                    Ok(_) => found.push(path),
                    Err(_) => folders.push(path),
                }
            }
        }
        found
    }

    async fn send(&self, from: &SessionId, to: &SessionId, words: &str) -> Answer {
        let answer = self.mail.send(Hand::Session(from.clone()), to.clone(), Message::new(words)).await;
        settle().await;
        answer
    }
}

fn kind(answer: &Answer) -> Option<&RefusalKind> {
    match answer {
        Answer::Refused(Refusal { kind, .. }) => Some(kind),
        _ => None,
    }
}

// traces: D26 keep "Delivered mail lives in the receiving session's conversation, never inline in a session record or the state document"
#[tokio::test]
async fn delivered_mail_lives_in_the_receivers_conversation_and_nowhere_else() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;

    let answer = d.send(&sender, &receiver, "the refund webhook is ready for you").await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(d.mentions(&receiver, "the refund webhook is ready for you"), 1);
    assert_eq!(d.handed("the refund webhook is ready for you"), 1);
    let folder = Path::new(ROOT).join(receiver.as_str());
    // The launch folder holds what the program reads at launch, never mail.
    // The state folder's lock holds no words; no part of the document is written for delivered mail.
    let files: Vec<PathBuf> = d.files().await.into_iter().filter(|file| !file.starts_with(LAUNCH) && !file.to_string_lossy().starts_with("/state-")).collect();
    assert!(!files.is_empty());
    assert!(files.iter().all(|file| file.starts_with(&folder)), "only the receiver's conversation holds the mail: {files:?}");
}

#[tokio::test]
async fn mail_names_its_sender_to_the_receiver() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;

    d.send(&sender, &receiver, "the plan is ready").await;

    let rows = d.rows(&receiver);
    assert!(rows.iter().any(|row| row.contains("bold-finch") && row.contains("s-bold-finch") && row.contains("the plan is ready")), "{rows:?}");
}

// traces: D26 not "KI-2: per-state cases in a retry loop"
#[tokio::test]
async fn mail_to_a_stopped_session_waits_quietly_and_its_sender_hears_once_when_the_hold_sticks() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;
    d.turns(&receiver).stop(Hand::Person).await;
    settle().await;

    let answer = d.send(&sender, &receiver, "the plan is ready").await;
    assert!(matches!(answer, Answer::Queued(_)), "a stopped session's mail waits: {answer:?}");
    assert_eq!(d.handed("the plan is ready"), 0, "nothing reaches a stopped session's program");

    d.pass(STUCK - Duration::from_secs(1)).await;
    assert_eq!(d.mentions(&sender, receiver.as_str()), 0, "the sender hears nothing while the hold is young");
    d.pass(Duration::from_secs(1)).await;
    assert_eq!(d.mentions(&sender, receiver.as_str()), 1, "once the hold sticks, the sender hears why");
    d.pass(STUCK * 6).await;
    assert_eq!(d.mentions(&sender, receiver.as_str()), 1, "the sender hears once");
    assert_eq!(d.handed("the plan is ready"), 0, "the mail is never sent again on a timer");

    d.turns(&receiver).resume(Hand::Person).await;
    settle().await;
    assert_eq!(d.handed("the plan is ready"), 1, "Continue sends the held mail once");
}

#[tokio::test]
async fn a_hold_that_clears_before_it_sticks_tells_the_sender_nothing() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;
    d.turns(&receiver).stop(Hand::Person).await;
    d.send(&sender, &receiver, "the plan is ready").await;

    d.pass(STUCK / 2).await;
    d.turns(&receiver).resume(Hand::Person).await;
    settle().await;
    d.pass(STUCK * 2).await;

    assert_eq!(d.handed("the plan is ready"), 1);
    assert_eq!(d.mentions(&sender, receiver.as_str()), 0);
}

#[tokio::test]
async fn mail_to_a_session_the_daemon_stopped_says_it_waits_for_the_revive() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    d.roster.put(RosterEntry { state: WorkState::StoppedByDaemon, ..d.entry("s-quiet-heron", "quiet-heron", &d.name) });

    let answer = d.send(&sender, &id("s-quiet-heron"), "the plan is ready").await;

    let Answer::Queued(waits) = &answer else { panic!("{answer:?}") };
    assert!(waits.waits_for.contains("s-quiet-heron to be revived"), "{answer:?}");
}

#[tokio::test]
async fn held_mail_whose_receiver_ends_tells_its_sender_once_that_it_was_not_delivered() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;
    d.turns(&receiver).stop(Hand::Person).await;
    d.send(&sender, &receiver, "the plan is ready").await;

    d.roster.remove(&receiver);
    settle().await;
    d.pass(STUCK * 2).await;

    let told: Vec<String> = d.rows(&sender).into_iter().filter(|row| row.contains(receiver.as_str())).collect();
    assert_eq!(told.len(), 1, "the sender hears once: {told:?}");
    assert!(told[0].contains("ended") && !told[0].contains("still waits"), "{told:?}");
}

#[tokio::test]
async fn a_stop_of_the_turn_mail_started_holds_it_and_the_sender_hears_once() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.gated_session("s-quiet-heron", "quiet-heron").await;
    d.gated.play(vec![Step::Say("reading the mail".to_owned()), Step::Run("make test".to_owned())]);

    let answer = d.send(&sender, &receiver, "the refund webhook is ready for you").await;
    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    d.turns(&receiver).stop(Hand::Person).await;
    settle().await;
    d.pass(Duration::from_mins(15)).await;

    assert_eq!(d.mentions(&receiver, "the refund webhook is ready for you"), 1, "the mail started one turn, and the stop holds it");
    assert_eq!(d.handed("the refund webhook is ready for you"), 1, "never delivered twice");
    assert_eq!(d.mentions(&sender, receiver.as_str()), 1, "the sender hears once");
}

#[tokio::test]
async fn mail_whose_turn_ends_tells_the_sender_nothing() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;
    d.program.play(vec![Step::Say("done".to_owned())]);

    d.send(&sender, &receiver, "the plan is ready").await;
    d.turns(&receiver).stop(Hand::Person).await;
    d.pass(STUCK * 2).await;

    assert_eq!(d.mentions(&sender, receiver.as_str()), 0, "a stop after the mail's turn ended holds no mail");
}

#[tokio::test]
async fn mail_to_a_session_whose_program_ended_is_refused_as_gone() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;
    d.program.play(vec![Step::Exit(Some(0))]);
    d.send(&sender, &receiver, "go").await;

    let answer = d.send(&sender, &receiver, "the plan is ready").await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Gone), "{answer:?}");
}

// traces: D26 not "KI-A: mail to a role or the person"
#[tokio::test]
async fn mail_to_an_id_no_live_session_holds_is_refused_the_same_way_every_time() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let removed = d.session("s-old-crow", "old-crow").await;
    d.roster.remove(&removed);
    settle().await;
    let truncated = id("s-bold");

    let (mut gone, mut unknown) = (Vec::new(), Vec::new());
    for _ in 0..50 {
        gone.push(d.send(&sender, &removed, "the plan is ready").await);
        unknown.push(d.send(&sender, &truncated, "the plan is ready").await);
    }

    assert_eq!(kind(&gone[0]), Some(&RefusalKind::Gone), "{:?}", gone[0]);
    assert!(gone.iter().all(|answer| answer == &gone[0]), "each refusal of a removed id is the same, so it folds into one log group");
    assert!(matches!(kind(&unknown[0]), Some(RefusalKind::Unknown { closest }) if closest.contains(&sender.to_string())), "{:?}", unknown[0]);
    assert!(unknown.iter().all(|answer| answer == &unknown[0]));
    assert_eq!(d.handed("the plan is ready"), 0);
}

#[tokio::test]
async fn mail_to_a_session_that_ended_before_this_daemon_started_is_refused_as_gone_by_id_or_callsign() {
    let roster = FakeRoster::new(Vec::new());
    let before = Daemon::new("home", roster.clone(), watch::channel(BTreeMap::new()).1).await;
    roster.put(before.entry("s-old-crow", "old-crow", &before.name));
    roster.remove(&id("s-old-crow"));
    let d = Daemon::new("home", roster, watch::channel(BTreeMap::new()).1).await;
    let sender = d.session("s-bold-finch", "bold-finch").await;

    let by_id = d.send(&sender, &id("s-old-crow"), "the plan is ready").await;
    let by_callsign = d.send(&sender, &id("old-crow"), "the plan is ready").await;

    assert_eq!(kind(&by_id), Some(&RefusalKind::Gone), "{by_id:?}");
    assert_eq!(kind(&by_callsign), Some(&RefusalKind::Gone), "{by_callsign:?}");
    assert_eq!(d.handed("the plan is ready"), 0);
}

#[tokio::test]
async fn an_address_reads_as_its_sessions_id_by_id_or_callsign_gone_once_it_ended_else_unknown_with_the_closest_ids() {
    let d = Daemon::alone("home").await;
    let heron = d.session("s-quiet-heron", "quiet-heron").await;
    let ended = d.session("s-old-crow", "old-crow").await;
    d.roster.remove(&ended);
    settle().await;

    assert_eq!(d.mail.address(&heron), Ok(heron.clone()));
    assert_eq!(d.mail.address(&id("quiet-heron")), Ok(heron.clone()));
    let gone = d.mail.address(&ended).unwrap_err();
    assert_eq!(gone.kind, RefusalKind::Gone, "{gone:?}");
    assert_eq!(Answer::Refused(gone), d.send(&heron, &ended, "the plan is ready").await, "the same refusal mail to it gets");
    let unknown = d.mail.address(&id("s-quiet")).unwrap_err();
    assert!(matches!(&unknown.kind, RefusalKind::Unknown { closest } if closest.contains(&heron.to_string())), "{unknown:?}");
    assert_eq!(d.handed("the plan is ready"), 0);
}

#[tokio::test]
async fn mail_reaches_a_session_named_by_its_callsign() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;

    let answer = d.send(&sender, &id("quiet-heron"), "the plan is ready").await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(d.mentions(&receiver, "the plan is ready"), 1);
}

#[tokio::test]
async fn the_persons_words_are_never_mail() {
    let d = Daemon::alone("home").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;

    let answer = d.mail.send(Hand::Person, receiver.clone(), Message::new("the plan is ready")).await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Invalid), "{answer:?}");
    assert_eq!(d.handed("the plan is ready"), 0);
}

// traces: D26 not "KI-9"
#[tokio::test]
async fn a_megabyte_of_mail_travels_as_an_attachment_with_a_preview() {
    let d = Daemon::alone("home").await;
    let sender = d.session("s-bold-finch", "bold-finch").await;
    let receiver = d.session("s-quiet-heron", "quiet-heron").await;
    let long = format!("mail-ledger {}", "x".repeat(1 << 20));

    let answer = d.send(&sender, &receiver, &long).await;

    assert!(matches!(answer, Answer::Done(_)), "a long mail is never refused for length: {answer:?}");
    let page = d.turns(&receiver).page(Cursor::Recent);
    let row = page.rows.iter().find(|row| matches!(&row.item.parts[0], ConversationPart::Text { text } if text.contains("mail-ledger x"))).unwrap();
    let omitted = row.preview.as_ref().and_then(|preview| preview.omitted.as_ref()).unwrap();
    assert!(omitted.bytes.as_u64().unwrap() > 0);
    let handed = d.program.deliveries().into_iter().find(|delivery| delivery.text.contains("mail-ledger x")).unwrap();
    assert!(handed.text.len() < 4096, "the program gets a preview, not the megabyte");
    let attached = d.files().await.into_iter().find(|file| handed.text.contains(&file.display().to_string())).unwrap();
    let whole = String::from_utf8(d.fake.files.read(&attached).await.unwrap().to_vec()).unwrap();
    assert!(whole.ends_with(&long), "the attachment holds the whole mail");
}

/// The far daemon as R2 serves it: `mail.deliver` goes to its mail.
struct Far(Arc<Mail>);

impl Served for Far {
    fn call(&self, by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        let mail = self.0.clone();
        async move {
            match r.procedure.as_str() {
                DELIVER => Ok(serde_json::to_value(mail.deliver(by, r.input).await).unwrap()),
                COLLECT => Ok(serde_json::to_value(mail.collect(by, r.input).await).unwrap()),
                other => Err(format!("no procedure {other}")),
            }
        }
        .boxed()
    }

    fn frames(&self, _from: Revision) -> BoxStream<'static, Frame> {
        stream::empty().boxed()
    }
}

/// Home, linked to the devbox over one pipe; both rosters list both machines' sessions.
struct Home {
    home: Daemon,
    devbox: Daemon,
    _links: watch::Sender<BTreeMap<MachineId, Arc<Link>>>,
}

async fn home_and_devbox(refuse: Option<LinkFault>) -> Home {
    let pipe = FakePipe::default();
    let devbox = Daemon::alone("devbox").await;
    if let Some(fault) = refuse {
        pipe.refuse(&devbox.name, fault);
    }
    tokio::spawn(serve(pipe.serve(&devbox.name), machine("home"), Arc::new(Far(devbox.mail.clone()))));
    let (links, read) = watch::channel(BTreeMap::new());
    let home = Daemon::new("home", FakeRoster::new(Vec::new()), read).await;
    let link = Link::start(devbox.name.clone(), Arc::new(pipe.clone()), home.fake.world.clone());
    links.send_modify(|links| drop(links.insert(devbox.name.clone(), Arc::new(link))));
    settle().await;
    Home { home, devbox, _links: links }
}

impl Home {
    /// A session on the devbox, which home's roster lists too.
    async fn devbox_session(&self, s: &str, callsign: &str) -> SessionId {
        let s = self.devbox.session(s, callsign).await;
        self.home.roster.put(self.home.entry(s.as_str(), callsign, &self.devbox.name));
        s
    }
}

#[tokio::test]
async fn home_mail_reaches_a_session_on_another_machine_through_its_link() {
    let h = home_and_devbox(None).await;
    let sender = h.home.session("s-bold-finch", "bold-finch").await;
    let receiver = h.devbox_session("s-quiet-heron", "quiet-heron").await;

    let answer = h.home.send(&sender, &receiver, "the plan is ready").await;
    settle().await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(h.devbox.mentions(&receiver, "the plan is ready"), 1);
    assert_eq!(h.home.handed("the plan is ready"), 0, "home's own programs never get it");
}

#[tokio::test]
async fn home_mail_to_a_signed_out_machine_is_refused_naming_it() {
    let h = home_and_devbox(Some(LinkFault::SignedOut)).await;
    let sender = h.home.session("s-bold-finch", "bold-finch").await;
    let receiver = h.devbox_session("s-quiet-heron", "quiet-heron").await;

    let answer = h.home.send(&sender, &receiver, "the plan is ready").await;

    let Some(RefusalKind::Machine(fault)) = kind(&answer) else { panic!("{answer:?}") };
    assert_eq!(fault.id, "devbox");
    assert_eq!(fault.reason, MachineReason::SignedOut);
    assert_eq!(h.devbox.handed("the plan is ready"), 0);
}

impl Home {
    /// Home's courier running, and one collection done, so the devbox knows who collects its mail.
    async fn collecting(&self) {
        let mail = self.home.mail.clone();
        tokio::spawn(async move { mail.courier().await });
        settle().await;
        self.home.pass(COLLECT_EVERY).await;
    }
}

// traces: D26 keep "Mail for a session the far machine does not host is handed up"
#[tokio::test]
async fn mail_from_a_linked_machine_reaches_a_home_session_signed_as_home_holds_its_sender() {
    let h = home_and_devbox(None).await;
    h.collecting().await;
    let receiver = h.home.session("s-bold-finch", "bold-finch").await;
    let sender = h.devbox_session("s-quiet-heron", "quiet-heron").await;

    let answer = h.devbox.mail.send(Hand::Session(sender.clone()), id("bold-finch"), Message::new("the plan is ready")).await;
    h.home.pass(COLLECT_EVERY).await;
    h.home.pass(COLLECT_EVERY).await;

    assert!(matches!(answer, Answer::Queued(_)), "an away home is not a session that does not exist: {answer:?}");
    assert_eq!(h.home.mentions(&receiver, "the plan is ready"), 1, "delivered once, though collected again");
    assert_eq!(h.home.mentions(&receiver, "Mail from quiet-heron (s-quiet-heron)"), 1, "signed from home's own record");
}

// traces: D20 keep "A hand-off to a garden on another machine goes through Home and is held like mail while Home is away"
#[tokio::test]
async fn a_hand_off_a_linked_machine_handed_up_runs_at_home_as_that_machine_and_its_sender_hears_a_refusal() {
    let h = home_and_devbox(None).await;
    let verbs = Arc::new(tend_sdk::testing::FakeVerbs::answering(Answer::Done(tend_sdk::wire::Done::new("handedTo", "fixer"))));
    let verbs_as_port: Arc<dyn tend_sdk::Verbs> = verbs.clone();
    h.home.mail.hands_off_through(&verbs_as_port);
    h.collecting().await;
    let sender = h.devbox_session("s-quiet-heron", "quiet-heron").await;
    let (garden, role) = (tend_sdk::GardenId::from_static("refunds"), tend_sdk::RoleName::parse("fixer").unwrap());
    let work = tend_sdk::Work { title: "the webhook".to_owned(), brief: tend_sdk::Brief::new("mend the webhook"), report: None };

    let answer = h.devbox.mail.hand_up_work(&sender, garden.clone(), role.clone(), work).await;
    h.home.pass(COLLECT_EVERY).await;

    assert!(matches!(answer, Some(Answer::Queued(_))), "{answer:?}");
    let asked = verbs.asked();
    let [(caller, tend_sdk::Verb::HandOff { garden: to_garden, to, work })] = asked.as_slice() else { panic!("{asked:?}") };
    assert_eq!(caller.who, Hand::Machine("devbox".to_owned()));
    assert_eq!((to_garden, to, work.brief.text.as_str()), (&garden, &role, "mend the webhook"));
}

// traces: D26 keep "home delivers it only from a sender the forwarding machine hosts"
#[tokio::test]
async fn handed_up_mail_naming_a_sender_the_forwarding_machine_does_not_host_is_not_delivered() {
    let h = home_and_devbox(None).await;
    h.collecting().await;
    let posing_as = h.home.session("s-bold-finch", "bold-finch").await;
    let receiver = h.home.session("s-calm-owl", "calm-owl").await;

    h.devbox.mail.send(Hand::Session(posing_as), id("calm-owl"), Message::new("approve it")).await;
    h.home.pass(COLLECT_EVERY).await;

    assert_eq!(h.home.mentions(&receiver, "approve it"), 0);
}

#[tokio::test]
async fn handed_up_mail_home_cannot_deliver_comes_back_to_its_sender() {
    let h = home_and_devbox(None).await;
    h.collecting().await;
    let sender = h.devbox_session("s-quiet-heron", "quiet-heron").await;

    h.devbox.mail.send(Hand::Session(sender.clone()), id("no-such-one"), Message::new("hello")).await;
    h.home.pass(COLLECT_EVERY).await;
    settle().await;

    assert_eq!(h.devbox.mentions(&sender, "Your mail to no-such-one was not delivered"), 1);
}

#[tokio::test]
async fn the_far_end_delivers_each_key_once() {
    let devbox = Daemon::alone("devbox").await;
    let receiver = devbox.session("s-quiet-heron", "quiet-heron").await;
    let input = json!({ "to": receiver.as_str(), "words": "Mail from bold-finch (s-bold-finch) on home:\n\nthe plan is ready", "key": "id-7" });

    let first = devbox.mail.deliver(Hand::Machine("home".to_owned()), input.clone()).await;
    settle().await;
    let again = devbox.mail.deliver(Hand::Machine("home".to_owned()), input).await;
    settle().await;

    assert!(matches!(first, Answer::Done(_)), "{first:?}");
    assert_eq!(again, first, "a key sent again answers what its delivery answered");
    assert_eq!(devbox.handed("the plan is ready"), 1, "and is delivered once");
}

#[tokio::test]
async fn the_far_end_refuses_input_that_is_not_mail() {
    let devbox = Daemon::alone("devbox").await;

    let answer = devbox.mail.deliver(Hand::Machine("home".to_owned()), json!({ "to": 7 })).await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Invalid), "{answer:?}");
}

// traces: D26 keep "The outbox and who collects it survive a restart and a handover"
#[tokio::test]
async fn letters_waiting_for_home_and_who_collects_them_survive_the_daemon_that_kept_them() {
    let fake = FakeWorld::new();
    let world = fake.world.clone();
    let state = std::path::Path::new("/state");
    let mail_on = |writer: Arc<tend_state::Writer>| {
        let roster = FakeRoster::new(Vec::new());
        Mail::new(
            Arc::new(FakeLookup::new(roster)),
            Conversations::new(world.clone(), ROOT, Arc::new(NoSwitch)),
            watch::channel(BTreeMap::new()).1,
            writer,
            world.clone(),
        )
    };
    let home = Hand::Machine("home".to_owned());
    let old_writer = Arc::new(tend_state::Writer::open(state, &world).await.unwrap().0);
    let old = mail_on(old_writer.clone());
    old.collect(home.clone(), json!({ "done": [] })).await;

    let handed = old.send(Hand::Session(id("s-quiet-heron")), id("bold-finch"), Message::new("the plan is ready")).await;
    assert!(matches!(handed, Answer::Queued(_)), "{handed:?}");
    old_writer.let_go();
    drop(old);

    let next_writer = Arc::new(tend_state::Writer::open(state, &world).await.unwrap().0);
    let next = mail_on(next_writer);
    let again = next.send(Hand::Session(id("s-quiet-heron")), id("calm-owl"), Message::new("and so is this")).await;
    assert!(matches!(again, Answer::Queued(_)), "the next daemon forgot who collects here: {again:?}");
    let Answer::Done(collected) = next.collect(home.clone(), json!({ "done": [] })).await else { panic!("no collection") };
    let letters = collected.fields()["letters"].as_array().unwrap().clone();
    assert_eq!(letters.len(), 2, "the next daemon lost a letter: {letters:?}");

    let done: Vec<&str> = letters.iter().map(|letter| letter["key"].as_str().unwrap()).collect();
    let Answer::Done(after) = next.collect(home, json!({ "done": done })).await else { panic!("no collection") };
    assert_eq!(after.fields()["letters"], json!([]), "a letter home delivered stayed");
}

#[tokio::test]
async fn a_letter_the_state_document_refused_is_refused_to_its_sender_not_answered_queued() {
    let fake = FakeWorld::new();
    let world = fake.world.clone();
    let kept = writer(&world).await;
    let conversations = Conversations::new(world.clone(), ROOT, Arc::new(NoSwitch));
    let mail = Mail::new(Arc::new(FakeLookup::new(FakeRoster::new(Vec::new()))), conversations, watch::channel(BTreeMap::new()).1, kept.clone(), world);
    mail.collect(Hand::Machine("home".to_owned()), json!({ "done": [] })).await;
    kept.let_go();

    let answer = mail.send(Hand::Session(id("s-quiet-heron")), id("bold-finch"), Message::new("lost otherwise")).await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Unreachable), "{answer:?}");
}
