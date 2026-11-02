//! shortcut: R2's launcher beside D11, holding what no card gives a module yet: each session's
//! launch (the one program, its plan and its helper credential), its `Turns` from D5, and the board
//! the app follows. D11 keeps every session's record, what it wears and the roster every reader
//! gets; this file goes once a card gives the launch plan to a module.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};

use futures::StreamExt;
use futures::future::{BoxFuture, ready};
use serde_json::{Value, json};
use tend_programs::{Guidance, Hook, LaunchPlan, LaunchRefusal, McpServer, Program, Route, Running, Skill, SkillName, TurnEvent, TurnEvents};
use tend_sdk::{Answer, Brief, Caller, Said, SessionLookup, SessionRef, Told, Words};
use tend_serve::{Snapshot, Speakers, same_credential};
use tend_sessions::{EndReason, Ended, Refused, SpawnSpec};
use tend_turns::{Conversations, Cursor, Delivered, Delivery, Launcher, Turns, When};
use tend_wire::r#gen::types::{
    ConversationPromptAnswer, ConversationPromptTurn, ConversationRecallAnswer, ConversationWithdrawn, Empty, SessionAwaitAnswer, SessionAwaitState,
    SessionsAbortInput, SessionsAwaitInput, SessionsAwaitInputSessionUntil, SessionsMoveInput, SessionsPromptInput, SessionsPromptInputDelivery,
    SessionsSpawnInput, SessionsTranscriptAnswer, SessionsTranscriptInput, SessionsTranscriptInputRead, SpawnAnswer,
};
use tend_wire::next::{Done, GardenId, Hand, IdError, Refusal, RefusalKind, ScarfId, SessionId, closest};
use tend_world::{Install, MachineId, World};
use tokio::sync::watch;

use crate::{Parts, unwired};

/// Where the helper reads the session it speaks for.
const CREDENTIAL: &str = "TEND_SESSION_TOKEN";

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn invalid(why: impl Into<String>) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why: why.into() }
}

/// D11's refusal, in C2's words.
fn refusal(refused: Refused) -> Refusal {
    match refused {
        Refused::Held(refusal) => refusal,
        Refused::Invalid(why) => invalid(why),
        Refused::NoSession(r) => Refusal { kind: RefusalKind::Unknown { closest: Vec::new() }, why: format!("no session {} is live", r.as_str()) },
        Refused::Ended(id) => Refusal { kind: RefusalKind::Gone, why: format!("{id} has ended") },
        Refused::Unwritten(why) => Refusal { kind: RefusalKind::Unreachable, why: format!("the session was not written: {why}") },
        other @ (Refused::Illegal { .. } | Refused::Superseded | Refused::Conflict) => invalid(format!("{other:?}")),
    }
}

struct Live {
    name: String,
    credential: String,
    turns: Turns,
    working: bool,
}

pub(crate) struct Sessions {
    world: World,
    machine: MachineId,
    garden: GardenId,
    /// The scarves an agent can wear: every compiled scarf that is not code-only.
    wearable: BTreeSet<ScarfId>,
    program: Arc<dyn Program>,
    helper: PathBuf,
    socket: PathBuf,
    cwd: PathBuf,
    /// Each session's launch files, in a folder of its own.
    launches: PathBuf,
    conversations: Conversations,
    /// D11: every session's record, what it wears and the roster.
    records: Arc<tend_sessions::Sessions>,
    live: Mutex<BTreeMap<SessionId, Live>>,
    board: watch::Sender<Snapshot>,
}

impl Sessions {
    pub(crate) fn new(w: World, install: &Install, parts: &Parts, conversations: Conversations, records: Arc<tend_sessions::Sessions>) -> Arc<Sessions> {
        let events = conversations.subscribe();
        let sessions = Arc::new(Sessions {
            world: w,
            machine: parts.machine.clone(),
            garden: parts.garden.clone(),
            wearable: parts.scarves.iter().filter(|scarf| !scarf.code_only).map(|scarf| scarf.id.clone()).collect(),
            program: parts.program.clone(),
            helper: parts.helper.clone(),
            socket: install.socket.clone(),
            cwd: install.data_dir.clone(),
            launches: install.data_dir.join("launches"),
            conversations,
            records,
            live: Mutex::default(),
            board: watch::Sender::new(Snapshot { revision: 0, stations: json!([]) }),
        });
        tokio::spawn(follow(Arc::downgrade(&sessions), events));
        sessions
    }

    /// Every conversation's turn events, as D5 tells them.
    pub(crate) fn turn_events(&self) -> Arc<dyn TurnEvents> {
        Arc::new(self.conversations.clone())
    }

    pub(crate) fn board(&self) -> watch::Receiver<Snapshot> {
        self.board.subscribe()
    }

    /// The session as it calls a tool now: running here, wearing what D11 records.
    pub(crate) fn caller(&self, id: &SessionId) -> Option<Caller> {
        if !lock(&self.live).contains_key(id) {
            return None;
        }
        let entry = self.records.find(&SessionRef::from(id))?;
        Some(Caller { who: Hand::Session(id.clone()), scarf: entry.scarf, garden: entry.garden })
    }

    /// The scarf a station names, when an agent can wear it.
    fn scarf(&self, station: &str) -> Result<ScarfId, Refusal> {
        ScarfId::parse(station).ok().filter(|scarf| self.wearable.contains(scarf)).ok_or_else(|| invalid(format!("no scarf {station} is compiled in")))
    }

    pub(crate) async fn spawn(&self, input: SessionsSpawnInput) -> Result<SpawnAnswer, Refusal> {
        let Some(conversation) = input.conversation else { return Err(invalid("this daemon spawns only conversations so far")) };
        let skills = conversation.skills.unwrap_or_default().into_iter().map(|(name, body)| Ok(Skill { name: SkillName::parse(name)?, body }));
        let skills = skills.collect::<Result<Vec<_>, IdError>>().map_err(|error| invalid(error.to_string()))?;
        let spec = SpawnSpec {
            scarf: self.scarf(&input.station_id)?,
            garden: self.garden.clone(),
            by: Hand::Person,
            program: Some(self.program.name()),
            credential: None,
            brief: None,
        };
        let id = self.records.spawn(spec).await.map_err(refusal)?;
        let turns = self.open(&id, Some(input.display_name), conversation.cwd.map(PathBuf::from), skills).await?;
        if let Some(words) = conversation.prompt {
            prompted(turns.deliver(Delivery { words, from: Hand::Person, when: When::Queue }).await)?;
        }
        Ok(SpawnAnswer { id: id.to_string(), fallback_from: None })
    }

    /// C5's `Verb::Start`: a session of `scarf` in the caller's garden, started by the caller's
    /// hand, whose first words are `brief`.
    pub(crate) async fn start(&self, caller: &Caller, scarf: ScarfId, brief: Brief) -> Answer {
        let words = brief.text.clone();
        let started = async {
            let spec = SpawnSpec {
                scarf: self.scarf(scarf.as_str())?,
                garden: caller.garden.clone(),
                by: caller.who.clone(),
                program: Some(self.program.name()),
                credential: None,
                brief: Some(brief),
            };
            let id = self.records.spawn(spec).await.map_err(refusal)?;
            let turns = self.open(&id, None, None, Vec::new()).await?;
            prompted(turns.deliver(Delivery { words, from: caller.who.clone(), when: When::Queue }).await)?;
            Ok::<_, Refusal>(id)
        };
        match started.await {
            Ok(id) => Answer::Done(Done::new("started", id.as_str())),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// C5's `Verb::End`: D11 ends `session` for the hand that started it, and its conversation and
    /// credential go with it.
    pub(crate) async fn end(&self, caller: &Caller, session: &SessionId, why: String) -> Answer {
        match self.records.cancel(&caller.who, session, why).await {
            Ok(Ended::Archived { kept }) => {
                for each in &kept {
                    tracing::warn!(session = session.as_str(), why = each.why, "an ended session holds this until the next sweep");
                }
                self.close(session);
                Answer::Done(Done::new("ended", session.as_str()))
            }
            Ok(Ended::NotLive) => Answer::Refused(refusal(Refused::Ended(session.clone()))),
            Ok(Ended::Unwritten(why)) => Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("{session} was not archived: {why}") }),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// The person moves a session to the station that wears `station_id`: D11 records the scarf, so
    /// its next tool list and every call it makes after are that scarf's.
    /// shortcut: the move changes the scarf only; its words to the session go once D5 delivers a
    /// move (KI-C), and a move to another garden once a station names its garden.
    pub(crate) async fn move_to(&self, input: SessionsMoveInput) -> Result<Empty, Refusal> {
        let id = SessionId::parse(input.id.as_str()).map_err(|error| invalid(error.to_string()))?;
        self.records.wear(&id, self.scarf(&input.station_id)?).await.map_err(refusal)?;
        Ok(Empty {})
    }

    /// Answers once the session is alive here.
    /// shortcut: only `alive` is awaited, and it answers at once, since a session is alive as its
    /// spawn answers; the other states and a message wait on D11's state reads.
    pub(crate) fn awaited(&self, input: &SessionsAwaitInput) -> Result<SessionAwaitAnswer, Refusal> {
        match &input.session {
            Some(session) if session.until == SessionsAwaitInputSessionUntil::Alive => {
                self.turns(&session.id)?;
                Ok(SessionAwaitAnswer::Session { state: SessionAwaitState::Alive })
            }
            _ => Err(unwired("awaiting a session's state other than alive, or a message, waits on D11's state reads")),
        }
    }

    /// Launches the session D11 recorded as `id`, on the route D11 resolved for it, shown as `name`
    /// or else its callsign; a launch its program refuses ends that record.
    async fn open(&self, id: &SessionId, name: Option<String>, cwd: Option<PathBuf>, skills: Vec<Skill>) -> Result<Turns, Refusal> {
        let Some(view) = self.records.get(&SessionRef::from(id)) else {
            return Err(Refusal { kind: RefusalKind::Gone, why: format!("{id} ended as it started") });
        };
        let name = name.unwrap_or(view.callsign);
        let credential = self.world.ids.mint().to_string();
        let plan = self.plan(id, &credential, cwd, skills, view.route);
        let running = match self.program.launch(plan).await {
            Ok(running) => running,
            Err(refused) => {
                let refusal = match refused {
                    LaunchRefusal::Missing(why) => Refusal { kind: RefusalKind::Unreachable, why },
                    LaunchRefusal::Invalid(why) => invalid(why),
                };
                self.records.end(id, EndReason::Quit { last_words: Some(refusal.why.clone()) }).await;
                return Err(refusal);
            }
        };
        Ok(self.run(id.clone(), name, credential, running).await)
    }

    fn plan(&self, id: &SessionId, credential: &str, cwd: Option<PathBuf>, skills: Vec<Skill>, route: Route) -> LaunchPlan {
        let env = BTreeMap::from([(CREDENTIAL.to_owned(), credential.to_owned())]);
        let socket = self.socket.display().to_string();
        let helper = |job: &str| (self.helper.clone(), vec![job.to_owned(), "--socket".to_owned(), socket.clone()]);
        let (command, args) = helper("mcp");
        let mcp = McpServer { command, args, env: env.clone() };
        let hook = self.program.can().gated().then(|| {
            let (command, args) = helper("hook");
            Hook { command, args, env }
        });
        LaunchPlan {
            cwd: cwd.unwrap_or_else(|| self.cwd.clone()),
            folder: self.launches.join(id.as_str()),
            guidance: Guidance::tend(),
            skills,
            route,
            mcp,
            hook,
            resume: None,
        }
    }

    async fn run(&self, id: SessionId, name: String, credential: String, running: Box<dyn Running>) -> Turns {
        let turns = self.conversations.start(id.clone(), running).await;
        lock(&self.live).insert(id, Live { name, credential, turns: turns.clone(), working: false });
        self.publish();
        turns
    }

    /// Lets an ended session's conversation and credential go.
    fn close(&self, id: &SessionId) {
        lock(&self.live).remove(id);
        self.publish();
    }

    fn turns(&self, id: &str) -> Result<Turns, Refusal> {
        let live = lock(&self.live);
        let found = SessionId::parse(id).ok().and_then(|id| live.get(&id).map(|live| live.turns.clone()));
        found
            .ok_or_else(|| Refusal { kind: RefusalKind::Unknown { closest: closest(id, live.keys().map(SessionId::as_str)) }, why: format!("no session {id}") })
    }

    pub(crate) async fn prompt(&self, input: SessionsPromptInput) -> Result<ConversationPromptAnswer, Refusal> {
        let when = match input.delivery {
            SessionsPromptInputDelivery::Queue => When::Queue,
            SessionsPromptInputDelivery::Steer => When::Steer,
        };
        let turns = self.turns(&input.id)?;
        let turn = prompted(turns.deliver(Delivery { words: input.message, from: Hand::Person, when }).await)?;
        Ok(ConversationPromptAnswer { turn })
    }

    pub(crate) async fn recall(&self, input: SessionsAbortInput) -> Result<ConversationRecallAnswer, Refusal> {
        let stopped = self.turns(&input.id)?.stop(Hand::Person).await;
        let withdrawn = stopped.withdrawn.into_iter().map(|message| ConversationWithdrawn { message, recall: None, attachments: Vec::new() }).collect();
        Ok(ConversationRecallAnswer { stopping: stopped.stopping, withdrawn })
    }

    pub(crate) fn transcript(&self, input: &SessionsTranscriptInput) -> Result<SessionsTranscriptAnswer, Refusal> {
        let row = input.cursor.as_deref().map(str::parse::<usize>).transpose().map_err(|error| invalid(format!("a cursor is a row number: {error}")))?;
        let cursor = match (&input.read, row) {
            (Some(SessionsTranscriptInputRead::Content), _) => return Err(invalid("reading a message's content waits on D26")),
            (Some(SessionsTranscriptInputRead::Older), Some(row)) => Cursor::Before(row),
            (Some(SessionsTranscriptInputRead::Newer), Some(row)) => Cursor::After(row),
            _ => Cursor::Recent,
        };
        let working = SessionId::parse(input.id.as_str()).ok().is_some_and(|id| lock(&self.live).get(&id).is_some_and(|live| live.working));
        let page = self.turns(&input.id)?.page(cursor);
        let revision = page.rows.last().and_then(|row| row.cursor.as_deref()).and_then(|cursor| cursor.parse::<u64>().ok()).map_or(0, |row| row + 1);
        serde_json::from_value(json!({
            "epoch": 0,
            "revision": revision,
            "status": if working { "running" } else { "idle" },
            "busy": null,
            "statusLine": null,
            "draft": page.draft,
            "items": page.rows,
        }))
        .map_err(|error| Refusal { kind: RefusalKind::Unreachable, why: format!("the transcript could not be written: {error}") })
    }

    /// The board the app follows.
    /// shortcut: the board is today's station-shaped stream the POC app decodes, until A2 fills
    /// C2's garden board from D21.
    fn publish(&self) {
        let live = lock(&self.live);
        let program = self.program.name().to_string();
        let shown: Vec<Value> = live
            .iter()
            .map(|(id, live)| {
                json!({
                    "id": id, "callsign": live.name, "displayName": live.name, "subtitle": null, "alive": true,
                    "machine": self.machine.to_string(),
                    "conversation": { "status": if live.working { "running" } else { "idle" }, "revision": 0, "epoch": 0, "program": program, "statusLine": null, "question": null },
                })
            })
            .collect();
        drop(live);
        self.board.send_modify(|board| {
            board.revision += 1;
            board.stations =
                json!([{ "id": self.garden.as_str(), "title": self.garden.as_str(), "sessions": shown, "boards": {}, "draw": null, "frame": null }]);
        });
    }
}

/// What a delivery answers the person, or the refusal it met.
fn prompted(delivered: Delivered) -> Result<ConversationPromptTurn, Refusal> {
    match delivered {
        Delivered::Started => Ok(ConversationPromptTurn::Started),
        Delivered::Queued => Ok(ConversationPromptTurn::Queued),
        Delivered::Steered => Ok(ConversationPromptTurn::Handled),
        Delivered::Held(_) => Ok(ConversationPromptTurn::Held),
        Delivered::Refused(refusal) => Err(refusal),
    }
}

/// Keeps each session's working state on the board as its turns start and rest.
async fn follow(sessions: Weak<Sessions>, mut events: futures::stream::BoxStream<'static, (SessionId, TurnEvent)>) {
    while let Some((id, event)) = events.next().await {
        let Some(sessions) = sessions.upgrade() else { return };
        let working = match event {
            TurnEvent::Started => true,
            TurnEvent::Ended | TurnEvent::Stopped(_) => false,
            _ => continue,
        };
        if let Some(live) = lock(&sessions.live).get_mut(&id) {
            live.working = working;
        }
        sessions.publish();
    }
}

/// What a session was told: the brief D11 keeps for it, refused as `Cx::told` refuses, and the
/// person's lines in its conversation here, as D5 reads them.
impl Words for Sessions {
    fn told(&self, session: &SessionId) -> BoxFuture<'_, Result<Told, Refusal>> {
        let told = self.records.brief(session).and_then(|brief| {
            let lines = self.turns(session.as_str())?.person_lines();
            Ok(Told { brief, said: lines.into_iter().map(|line| Said { line: line.line, answered: line.answered, at: line.at }).collect() })
        });
        Box::pin(ready(told))
    }
}

impl Speakers for Sessions {
    fn speaker(&self, credential: &str) -> Option<SessionId> {
        lock(&self.live).iter().find(|(_, live)| same_credential(credential, &live.credential)).map(|(id, _)| id.clone())
    }
}

/// A switch relaunches a session on another route; only D11 knows a session's launch inputs.
pub(crate) struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        Box::pin(ready(Err(LaunchRefusal::Invalid("switching a session's program waits on D11".to_owned()))))
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use std::path::Path;

    use tend_programs::{Capabilities, FakeProgram};
    use tend_repo::FakeRepo;
    use tend_state::Writer;
    use tend_terminal::FakeTerminal;
    use tend_wire::r#gen::types::SessionsSpawnInputConversation;

    use super::*;
    use crate::{TakeLanes, records, tracer};

    /// Sessions on a fake program, which tells what it was launched with, kept by D11.
    async fn spawning() -> (Arc<Sessions>, Arc<FakeProgram>) {
        let w = World::fake().world;
        let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), w.clone()));
        let no_lanes: TakeLanes = Box::new(|| Ok(Box::pin(futures::stream::empty())));
        let (repo, terminal) = (Arc::new(FakeRepo::default()), Arc::new(FakeTerminal::default()));
        let parts = tracer::parts("test", MachineId::parse("mac").unwrap(), program.clone(), PathBuf::from("/helper"), repo, terminal, no_lanes).unwrap();
        let install = Install::under(Path::new("/tend"));
        let (state, _) = Writer::open(&install.state_dir(), &w).await.unwrap();
        let held = records(&w, &install, parts.machine.clone(), parts.repo.clone(), parts.terminal.clone(), Arc::new(state));
        let (conversations, records) = held.await.unwrap();
        (Sessions::new(w, &install, &parts, conversations, Arc::new(records)), program)
    }

    fn person() -> Caller {
        Caller { who: Hand::Person, scarf: ScarfId::from_static("tracer"), garden: GardenId::from_static("tracer") }
    }

    fn on(station: &str, skills: Option<BTreeMap<String, String>>) -> SessionsSpawnInput {
        let conversation = SessionsSpawnInputConversation {
            prompt: None,
            program: Some("claude-code".to_owned()),
            cwd: None,
            env: None,
            skills,
            model: None,
            thinking_level: None,
            account: None,
            keep_alive: true,
        };
        SessionsSpawnInput {
            station_id: station.to_owned(),
            display_name: "skilled".to_owned(),
            subtitle: None,
            refs: None,
            launch: None,
            conversation: Some(conversation),
            resting: None,
            link: None,
            parent: None,
            unlisted: None,
        }
    }

    fn with_skill(name: &str, body: &str) -> SessionsSpawnInput {
        on("builder", Some(BTreeMap::from([(name.to_owned(), body.to_owned())])))
    }

    async fn spawned(sessions: &Sessions, input: SessionsSpawnInput) -> SessionId {
        SessionId::parse(sessions.spawn(input).await.unwrap().id).unwrap()
    }

    #[tokio::test]
    async fn a_spawns_skills_reach_its_launch_by_name() {
        let (sessions, program) = spawning().await;

        sessions.spawn(with_skill("tend-notes", "Keep notes as you go.")).await.unwrap();

        let launched = program.launches();
        assert_eq!(launched[0].skills, [Skill { name: SkillName::from_static("tend-notes"), body: "Keep notes as you go.".to_owned() }]);
    }

    #[tokio::test]
    async fn a_spawn_naming_a_skill_outside_a_skill_names_grammar_is_refused_and_launches_nothing() {
        let (sessions, program) = spawning().await;

        let refused = sessions.spawn(with_skill("../escape", "Write above the folder.")).await.expect_err("a skill named ../escape was spawned");

        assert!(matches!(refused.kind, RefusalKind::Invalid), "refused as {:?}", refused.kind);
        assert!(refused.why.contains("../escape"), "the refusal does not name the skill: {:?}", refused.why);
        assert!(program.launches().is_empty(), "a refused spawn launched its program");
    }

    #[tokio::test]
    async fn a_session_wears_its_stations_scarf_a_move_changes_what_it_calls_as_and_no_session_wears_a_scarf_not_compiled_in() {
        let (sessions, program) = spawning().await;
        let id = spawned(&sessions, on("builder", None)).await;

        let worn = sessions.caller(&id).map(|caller| caller.scarf);
        sessions.move_to(SessionsMoveInput { id: id.to_string(), station_id: "tracer".to_owned() }).await.unwrap();
        let moved = sessions.caller(&id).map(|caller| caller.scarf);
        let nowhere = sessions.move_to(SessionsMoveInput { id: id.to_string(), station_id: "nowhere".to_owned() }).await;
        let code_only = sessions.spawn(on(tracer::GATE, None)).await;

        assert_eq!((worn, moved), (Some(ScarfId::from_static("builder")), Some(ScarfId::from_static("tracer"))));
        assert!(matches!(nowhere, Err(Refusal { kind: RefusalKind::Invalid, .. })), "{nowhere:?}");
        assert!(matches!(code_only, Err(Refusal { kind: RefusalKind::Invalid, .. })), "an agent wears a code-only scarf: {code_only:?}");
        assert_eq!(program.launches().len(), 1, "a refused spawn launched its program");
    }

    #[tokio::test]
    async fn only_the_hand_that_spawned_a_session_ends_it_and_its_credential_then_speaks_for_none() {
        let (sessions, program) = spawning().await;
        let id = spawned(&sessions, on("builder", None)).await;
        let credential = program.launches()[0].mcp.env[CREDENTIAL].clone();
        let other = Caller { who: Hand::Tend, ..person() };

        let denied = sessions.end(&other, &id, "not mine".to_owned()).await;
        assert!(matches!(&denied, Answer::Refused(Refusal { kind: RefusalKind::Denied, .. })), "another hand ended it: {denied:?}");
        assert_eq!(sessions.speaker(&credential), Some(id.clone()), "a refused end let the credential go");

        let ended = sessions.end(&person(), &id, "done".to_owned()).await;
        assert!(matches!(ended, Answer::Done(_)), "the starting hand's end was refused: {ended:?}");
        assert_eq!(sessions.speaker(&credential), None, "an ended session's credential still speaks");
        assert!(sessions.records.ended(&SessionRef::from(&id)), "D11 does not hold the session as ended");
        let again = sessions.end(&person(), &id, "again".to_owned()).await;
        assert!(matches!(&again, Answer::Refused(Refusal { kind: RefusalKind::Gone, .. })), "ending it twice: {again:?}");
    }

    #[tokio::test]
    async fn a_start_in_a_scarf_no_agent_can_wear_is_refused_and_launches_nothing() {
        let (sessions, program) = spawning().await;
        let parent = spawned(&sessions, on("builder", None)).await;
        let caller = Caller { who: Hand::Session(parent), ..person() };

        let code_only = sessions.start(&caller, ScarfId::from_static(tracer::GATE), Brief::new("Judge.")).await;
        let nowhere = sessions.start(&caller, ScarfId::from_static("nowhere"), Brief::new("Wander.")).await;

        for started in [&code_only, &nowhere] {
            assert!(matches!(started, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{started:?}");
        }
        assert_eq!(program.launches().len(), 1, "a refused start launched its program");
    }

    #[tokio::test]
    async fn a_start_runs_as_its_starters_child_and_d11_keeps_its_brief() {
        let (sessions, program) = spawning().await;
        let parent = spawned(&sessions, on("builder", None)).await;
        let caller = Caller { who: Hand::Session(parent.clone()), ..person() };

        let started = sessions.start(&caller, ScarfId::from_static("tracer"), Brief::new("Read the notes.")).await;

        let Answer::Done(done) = started else { panic!("the start was refused: {started:?}") };
        let child = SessionId::parse(done.fields().get("started").and_then(Value::as_str).unwrap()).unwrap();
        assert_eq!(sessions.records.find(&SessionRef::from(&child)).unwrap().parent, Some(parent), "the child is not in its starter's tree");
        assert_eq!(sessions.records.brief(&child), Ok(Some(Brief::new("Read the notes."))));
        assert_eq!(program.launches().len(), 2, "the start launched no program");
        assert!(sessions.caller(&child).is_some(), "the started session does not call tools");
    }
}
