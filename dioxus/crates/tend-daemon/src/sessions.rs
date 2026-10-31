//! shortcut: a stand-in for D11 (sessions) holding only what the tracer slice needs: a session per
//! spawned conversation, its credential for the helper, its `Turns` from D5, the roster D3 reads and
//! the board the app follows. D11 replaces this file whole when it lands; nothing here is a design.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};

use futures::StreamExt;
use futures::future::{BoxFuture, ready};
use serde_json::{Value, json};
use tend_programs::{Credential, Guidance, Hook, LaunchPlan, LaunchRefusal, McpServer, Program, Route, Running, Skill, SkillName, TurnEvent, TurnEvents};
use tend_sdk::{Caller, Roster, RosterEntry, SessionLookup, SessionRef};
use tend_serve::{Snapshot, Speakers, same_credential};
use tend_turns::{Conversations, Cursor, Delivered, Delivery, Launcher, Turns, When};
use tend_wire::r#gen::types::{
    ConversationPromptAnswer, ConversationPromptTurn, ConversationRecallAnswer, ConversationWithdrawn, SessionsAbortInput, SessionsPromptInput,
    SessionsPromptInputDelivery, SessionsSpawnInput, SessionsTranscriptAnswer, SessionsTranscriptInput, SessionsTranscriptInputRead, SpawnAnswer,
};
use tend_wire::next::{GardenId, Hand, IdError, Refusal, RefusalKind, ScarfId, SessionId, WorkState};
use tend_world::{Install, MachineId, World};
use tokio::sync::watch;

use crate::Parts;

/// Where the helper reads the session it speaks for.
const CREDENTIAL: &str = "TEND_SESSION_TOKEN";

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn invalid(why: impl Into<String>) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why: why.into() }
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
    scarf: ScarfId,
    garden: GardenId,
    program: Arc<dyn Program>,
    helper: PathBuf,
    socket: PathBuf,
    cwd: PathBuf,
    /// Each session's launch files, in a folder of its own.
    launches: PathBuf,
    conversations: Conversations,
    live: Mutex<BTreeMap<SessionId, Live>>,
    roster: watch::Sender<Arc<Roster>>,
    board: watch::Sender<Snapshot>,
}

impl Sessions {
    pub(crate) fn new(w: World, install: &Install, parts: &Parts) -> Arc<Sessions> {
        let conversations = Conversations::new(w.clone(), install.data_dir.join("conversations"), Arc::new(NoSwitch));
        let events = conversations.subscribe();
        let sessions = Arc::new(Sessions {
            world: w,
            machine: parts.machine.clone(),
            scarf: parts.scarf.clone(),
            garden: parts.garden.clone(),
            program: parts.program.clone(),
            helper: parts.helper.clone(),
            socket: install.socket.clone(),
            cwd: install.data_dir.clone(),
            launches: install.data_dir.join("launches"),
            conversations,
            live: Mutex::default(),
            roster: watch::Sender::new(Arc::default()),
            board: watch::Sender::new(Snapshot { revision: 0, stations: json!([]) }),
        });
        tokio::spawn(follow(Arc::downgrade(&sessions), events));
        sessions
    }

    /// Every conversation's turn events, as D5 tells them.
    pub(crate) fn turn_events(&self) -> Arc<dyn TurnEvents> {
        Arc::new(self.conversations.clone())
    }

    /// This machine's conversations, which mail for its sessions goes into (D26).
    pub(crate) fn conversations(&self) -> Conversations {
        self.conversations.clone()
    }

    pub(crate) fn board(&self) -> watch::Receiver<Snapshot> {
        self.board.subscribe()
    }

    /// The session as it calls a tool now.
    pub(crate) fn caller(&self, id: &SessionId) -> Option<Caller> {
        lock(&self.live).contains_key(id).then(|| Caller { who: Hand::Session(id.clone()), scarf: self.scarf.clone(), garden: self.garden.clone() })
    }

    pub(crate) async fn spawn(&self, input: SessionsSpawnInput) -> Result<SpawnAnswer, Refusal> {
        let Some(conversation) = input.conversation else { return Err(invalid("this daemon spawns only conversations so far")) };
        let skills = conversation.skills.unwrap_or_default().into_iter().map(|(name, body)| Ok(Skill { name: SkillName::parse(name)?, body }));
        let skills = skills.collect::<Result<Vec<_>, IdError>>().map_err(|error| invalid(error.to_string()))?;
        let id = SessionId::parse(format!("s-{}", self.world.ids.mint())).map_err(|error| invalid(error.to_string()))?;
        let credential = self.world.ids.mint().to_string();
        let plan = self.plan(&id, &credential, conversation.cwd.map(PathBuf::from), skills);
        let running = self.program.launch(plan).await.map_err(|refusal| match refusal {
            LaunchRefusal::Missing(why) => Refusal { kind: RefusalKind::Unreachable, why },
            LaunchRefusal::Invalid(why) => invalid(why),
        })?;
        let turns = self.start(id.clone(), input.display_name, credential, running).await;
        if let Some(words) = conversation.prompt {
            prompted(turns.deliver(Delivery { words, from: Hand::Person, when: When::Queue }).await)?;
        }
        Ok(SpawnAnswer { id: id.to_string(), fallback_from: None })
    }

    fn plan(&self, id: &SessionId, credential: &str, cwd: Option<PathBuf>, skills: Vec<Skill>) -> LaunchPlan {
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
            route: Route { program: self.program.name(), credential: Credential::Own, model: None, effort: None },
            mcp,
            hook,
            resume: None,
        }
    }

    async fn start(&self, id: SessionId, name: String, credential: String, running: Box<dyn Running>) -> Turns {
        let turns = self.conversations.start(id.clone(), running).await;
        lock(&self.live).insert(id, Live { name, credential, turns: turns.clone(), working: false });
        self.publish();
        turns
    }

    fn turns(&self, id: &str) -> Result<Turns, Refusal> {
        let live = lock(&self.live);
        let found = SessionId::parse(id).ok().and_then(|id| live.get(&id).map(|live| live.turns.clone()));
        found.ok_or_else(|| Refusal {
            kind: RefusalKind::Unknown { closest: live.keys().take(3).map(ToString::to_string).collect() },
            why: format!("no session {id}"),
        })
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

    /// The roster D3 reads, and the board the app follows.
    /// shortcut: the board is today's station-shaped stream the POC app decodes, until A2 fills
    /// C2's garden board from D21.
    fn publish(&self) {
        let live = lock(&self.live);
        let entries = live
            .iter()
            .map(|(id, live)| RosterEntry {
                id: id.clone(),
                callsign: live.name.clone(),
                scarf: self.scarf.clone(),
                garden: self.garden.clone(),
                host: self.machine.clone(),
                worktree: None,
                state: if live.working { WorkState::Working { verb: "working".to_owned() } } else { WorkState::Idle },
                parent: None,
            })
            .collect();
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
        self.roster.send_replace(Arc::new(Roster { entries }));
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

/// Keeps each session's working state as its turns start and rest.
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

impl Speakers for Sessions {
    fn speaker(&self, credential: &str) -> Option<SessionId> {
        lock(&self.live).iter().find(|(_, live)| same_credential(credential, &live.credential)).map(|(id, _)| id.clone())
    }
}

impl SessionLookup for Sessions {
    fn find(&self, r: &SessionRef) -> Option<RosterEntry> {
        self.roster.borrow().find(r).cloned()
    }

    fn watch(&self) -> watch::Receiver<Arc<Roster>> {
        self.roster.subscribe()
    }

    /// No session ends here: ending one waits on D11.
    fn ended(&self, _r: &SessionRef) -> bool {
        false
    }
}

/// A switch relaunches a session on another route; only D11 knows a session's launch inputs.
struct NoSwitch;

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
    use tend_wire::r#gen::types::SessionsSpawnInputConversation;

    use super::*;
    use crate::{TakeLanes, tracer};

    /// Sessions on a fake program, which tells what it was launched with.
    fn spawning() -> (Arc<Sessions>, Arc<FakeProgram>) {
        let w = World::fake().world;
        let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), w.clone()));
        let no_lanes: TakeLanes = Box::new(|| Ok(Box::pin(futures::stream::empty())));
        let parts = tracer::parts("test", MachineId::parse("mac").unwrap(), program.clone(), PathBuf::from("/helper"), Arc::new(FakeRepo::default()), no_lanes)
            .unwrap();
        (Sessions::new(w, &Install::under(Path::new("/tend")), &parts), program)
    }

    fn with_skill(name: &str, body: &str) -> SessionsSpawnInput {
        let conversation = SessionsSpawnInputConversation {
            prompt: None,
            program: Some("claude-code".to_owned()),
            cwd: None,
            env: None,
            skills: Some(BTreeMap::from([(name.to_owned(), body.to_owned())])),
            model: None,
            thinking_level: None,
            account: None,
            keep_alive: true,
        };
        SessionsSpawnInput {
            station_id: "builder".to_owned(),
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

    #[tokio::test]
    async fn a_spawns_skills_reach_its_launch_by_name() {
        let (sessions, program) = spawning();

        sessions.spawn(with_skill("tend-notes", "Keep notes as you go.")).await.unwrap();

        let launched = program.launches();
        assert_eq!(launched[0].skills, [Skill { name: SkillName::from_static("tend-notes"), body: "Keep notes as you go.".to_owned() }]);
    }

    #[tokio::test]
    async fn a_spawn_naming_a_skill_outside_a_skill_names_grammar_is_refused_and_launches_nothing() {
        let (sessions, program) = spawning();

        let refused = sessions.spawn(with_skill("../escape", "Write above the folder.")).await.expect_err("a skill named ../escape was spawned");

        assert!(matches!(refused.kind, RefusalKind::Invalid), "refused as {:?}", refused.kind);
        assert!(refused.why.contains("../escape"), "the refusal does not name the skill: {:?}", refused.why);
        assert!(program.launches().is_empty(), "a refused spawn launched its program");
    }
}
