//! shortcut: R2's launcher beside D11, holding what no card gives a module yet: each session's
//! launch (the program its route names, its plan and its helper credential), its `Turns` from D5, and the board
//! the app follows. D11 keeps every session's record, what it wears and the roster every reader
//! gets; this file goes once a card gives the launch plan to a module.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError, Weak};
use std::time::Duration;

use futures::StreamExt;
use futures::future::{BoxFuture, ready};
use serde_json::{Value, json};
use tend_boot::{CONTINUE, Relaunch};
use tend_files::Uploads;
use tend_machines::{Machines, StartedBy};
use tend_programs::calls::OwnCall;
use tend_programs::{
    Guidance, Hook, LaunchPlan, LaunchRefusal, McpServer, ModelId, Program, ProgramName, Resume, Route, Running, Skill, SkillName, TurnEvent, TurnEvents,
};
use tend_sdk::{Answer, Brief, CallKind, Caller, CheckId, Gated, GatedCall, Said, SessionLookup, SessionRef, Told, ToolId, Words};
use tend_serve::{Snapshot, Speakers, mcp_name, same_credential};
use tend_sessions::{EndReason, Ended, Refused, SessionView, SpawnSpec, Spawned};
use tend_settings::Settings;
use tend_turns::{AttachedFile, Conversations, Cursor, Delivered, Delivery, Launcher, Pages, Turns, When};
use tend_wire::r#gen::types::{
    ConversationPromptAnswer, ConversationPromptTurn, ConversationRecallAnswer, ConversationWithdrawn, Empty, SessionAwaitAnswer, SessionAwaitState,
    SessionsAbortInput, SessionsAwaitInput, SessionsAwaitInputSessionUntil, SessionsMoveInput, SessionsPromptInput, SessionsPromptInputAttachmentsItem,
    SessionsPromptInputDelivery, SessionsRestInput, SessionsReviveInput, SessionsReviveInputThen, SessionsSpawnInput, SessionsTranscriptAnswer,
    SessionsTranscriptInput, SessionsTranscriptInputRead, SpawnAnswer,
};
use tend_wire::next::{Done, GardenId, Hand, IdError, Refusal, RefusalKind, ScarfId, SessionId, WorkState, closest};
use tend_world::{At, Install, MachineId, World};
use tokio::sync::{oneshot, watch};

use crate::scopes::{Scopes, Share, watch_shares};
use crate::{HomeTendy, Parts, unwired};

/// Where the helper reads the session it speaks for.
const CREDENTIAL: &str = "TEND_SESSION_TOKEN";

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(crate) fn invalid(why: impl Into<String>) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why: why.into() }
}

/// `read`, a call of `tool` with `input`, as the session makes it in its folder: the hook's own
/// `cwd` when it lies inside the folder the session was `launched` in, else that one. A relative
/// path the hook names from outside it lands nowhere the rules can read, so it is unread.
fn gated_in(read: OwnCall, tool: &str, input: Value, cwd: Option<&str>, launched: PathBuf) -> Gated {
    let inside = cwd.map(PathBuf::from).filter(|cwd| cwd.starts_with(&launched) && !cwd.components().any(|part| part == Component::ParentDir));
    let moved = cwd.is_some() && inside.is_none();
    let cwd = inside.unwrap_or(launched);
    match read {
        OwnCall::Command(line) => Gated::Command { line, cwd },
        OwnCall::Tool { kind, subject } => {
            let path = matches!(kind, CallKind::Edit | CallKind::Read);
            let subject = subject.filter(|subject| !(moved && path && !subject.starts_with(['/', '~'])));
            Gated::Program { tool: tool.to_owned(), input, kind, subject, cwd }
        }
    }
}

fn gone(id: &SessionId) -> Refusal {
    Refusal { kind: RefusalKind::Gone, why: format!("{id} does not run here") }
}

struct Live {
    program: Arc<dyn Program>,
    /// The folder it was launched to work in.
    cwd: PathBuf,
    credential: String,
    turns: Turns,
    working: bool,
    /// The scarf it wore when it launched, whose tools its program lists.
    launched_on: ScarfId,
}

pub(crate) struct Sessions {
    /// Who tends Home, when this daemon has one to stand.
    home_tendy: Option<HomeTendy>,
    /// Itself, for the rest of a launch that goes on once it waits in line for memory.
    this: Weak<Sessions>,
    world: World,
    machine: MachineId,
    garden: GardenId,
    /// The scarves an agent can wear, each with the tools it picks: every compiled scarf that is not
    /// code-only.
    wearable: BTreeMap<ScarfId, Vec<ToolId>>,
    /// Every program a session may run, by its name.
    programs: BTreeMap<ProgramName, Arc<dyn Program>>,
    helper: PathBuf,
    socket: PathBuf,
    /// Where a session that holds no worktree and names no folder works: a folder of its own here.
    work: PathBuf,
    uploads: Uploads,
    conversations: Conversations,
    /// D11: every session's record, what it wears and the roster.
    records: Arc<tend_sessions::Sessions>,
    live: Mutex<BTreeMap<SessionId, Live>>,
    /// The pages of each session read while no program runs for it, decoded once: the words it held
    /// stay in its folder, and go to it in order when it wakes (c3d832889).
    rested: Mutex<BTreeMap<SessionId, Pages>>,
    /// The resting sessions whose pages the board has asked to read back once, for their last line.
    read_back: Mutex<BTreeSet<SessionId>>,
    /// The sessions the person rested while a turn ran, which `Continue` then carries on.
    cut_off: Mutex<BTreeSet<SessionId>>,
    /// Held while a session's program launches, so words that wake it revive it once.
    /// shortcut: one for every session, so a slow launch holds others' wakes and launches, until one
    /// is kept per session.
    launching: tokio::sync::Mutex<()>,
    /// This machine's memory line, which every launch waits in.
    machines: Arc<Machines>,
    /// The memory share each session's program runs in, where this machine gives one.
    shares: Option<Arc<Scopes>>,
    /// The sessions whose launch waits for memory, since when.
    waiting: Mutex<BTreeMap<SessionId, At>>,
    /// The rows each linked machine draws for its own sessions, shown beside the ones here.
    far: Mutex<Vec<crate::lookup::FarRow>>,
    board: watch::Sender<Snapshot>,
    /// Home's settings, which name the MCP servers every launch takes beside Tend's own.
    settings: Arc<Settings>,
}

impl Sessions {
    #[expect(clippy::too_many_arguments, reason = "each is an owner the composition root already holds")]
    pub(crate) fn new(
        w: World,
        install: &Install,
        parts: &Parts,
        conversations: Conversations,
        records: Arc<tend_sessions::Sessions>,
        board: watch::Sender<Snapshot>,
        machines: Arc<Machines>,
        settings: Arc<Settings>,
    ) -> Arc<Sessions> {
        let events = conversations.subscribe();
        let sessions = Arc::new_cyclic(|this| Sessions {
            this: this.clone(),
            uploads: Uploads::new(w.clone(), install.data_dir.join("uploads")),
            world: w,
            machine: parts.machine.clone(),
            garden: parts.garden.clone(),
            wearable: wearable(parts),
            home_tendy: parts.home_tendy.clone(),
            programs: parts.programs.iter().map(|program| (program.name(), program.clone())).collect(),
            helper: parts.helper.clone(),
            socket: install.socket.clone(),
            work: install.data_dir.join("work"),
            conversations,
            records,
            live: Mutex::default(),
            rested: Mutex::default(),
            read_back: Mutex::default(),
            cut_off: Mutex::default(),
            launching: tokio::sync::Mutex::default(),
            machines,
            shares: parts.memory_shares.clone(),
            waiting: Mutex::default(),
            far: Mutex::default(),
            board,
            settings,
        });
        tokio::spawn(follow(Arc::downgrade(&sessions), events));
        if let Some(shares) = &sessions.shares {
            tokio::spawn(watch_shares(Arc::downgrade(shares), sessions.conversations.clone(), sessions.world.clone()));
        }
        tokio::spawn(clear_work(Arc::downgrade(&sessions), sessions.records.watch()));
        sessions
    }

    /// Whether `view` is the session that tends Home: one wearing its scarf there.
    // shortcut: read off the scarf and garden, so a session moved onto Home's scarf counts too; a kept mark on the record once the state ladder takes one.
    fn tends_home(&self, view: &SessionView) -> bool {
        self.home_tendy.as_ref().is_some_and(|home| home.scarf == view.scarf) && view.garden == self.garden
    }

    /// The session that tends Home: the one wearing its scarf there.
    pub(crate) fn home_tendy(&self) -> Option<SessionId> {
        let home = self.home_tendy.as_ref()?;
        let roster = self.records.watch().borrow().clone();
        roster.entries.iter().find(|entry| entry.scarf == home.scarf && entry.garden == self.garden).map(|entry| entry.id.clone())
    }

    /// Records the Home Tendy if none stands. It rests, launching nothing and spending nothing, until
    /// the person's words wake it.
    pub(crate) async fn stand_home_tendy(&self) {
        let Some(home) = &self.home_tendy else { return };
        if self.home_tendy().is_some() {
            return;
        }
        let spec = SpawnSpec {
            scarf: home.scarf.clone(),
            garden: self.garden.clone(),
            by: Hand::Tend,
            program: None,
            credential: None,
            model: None,
            brief: Some(home.brief.clone()),
            skills: Vec::new(),
        };
        match self.records.spawn(spec).await {
            Ok(id) => {
                tracing::info!(session = %id, "the Home Tendy stands, resting");
                self.publish();
            }
            Err(refused) => tracing::warn!(?refused, "the Home Tendy did not stand; the next boot tries again"),
        }
    }

    /// The session compacts itself once its running turn rests, as D5 runs it.
    pub(crate) async fn compact(&self, session: &SessionId, keep: String) -> Result<(), Refusal> {
        self.conversations.compact(session, keep).await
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

    /// A call the session's program is about to make, as its hook at `door` names it, read by that
    /// program's port into the call the gate judges (`gated_in`).
    pub(crate) fn own_call(&self, id: &SessionId, door: &str, tool: &str, input: Value, cwd: Option<&str>) -> Result<GatedCall, Refusal> {
        let (program, launched) = lock(&self.live).get(id).map(|live| (live.program.clone(), live.cwd.clone())).ok_or_else(|| gone(id))?;
        if program.name().as_str() != door {
            return Err(invalid(format!("{id} runs {}, so its hook does not speak as {door}", program.name())));
        }
        let read = program.own_call(tool, &input).ok_or_else(|| invalid(format!("Tend cannot read the calls of {door}")))?;
        let gated = gated_in(read, tool, input, cwd, launched);
        let caller = self.caller(id).ok_or_else(|| gone(id))?;
        let check = CheckId::parse(self.world.ids.mint().as_str()).map_err(|error| invalid(error.to_string()))?;
        Ok(GatedCall::by_caller(check, caller, gated, self.world.clock.wall()))
    }

    /// The scarf a station names, when an agent can wear it.
    fn scarf(&self, station: &str) -> Result<ScarfId, Refusal> {
        ScarfId::parse(station).ok().filter(|scarf| self.wearable.contains_key(scarf)).ok_or_else(|| invalid(format!("no scarf {station} is compiled in")))
    }

    pub(crate) async fn spawn(&self, input: SessionsSpawnInput) -> Result<SpawnAnswer, Refusal> {
        self.spawn_in(self.garden.clone(), input).await
    }

    pub(crate) async fn spawn_in(&self, garden: GardenId, input: SessionsSpawnInput) -> Result<SpawnAnswer, Refusal> {
        let Some(conversation) = input.conversation else { return Err(invalid("this daemon spawns only conversations so far")) };
        if conversation.seat.is_some() || input.resting.as_ref().is_some_and(|resting| resting.seat.is_some()) {
            return Err(invalid("Seats are not in the Rust app yet"));
        }
        let skills = conversation.skills.unwrap_or_default().into_iter().map(|(name, body)| Ok(Skill { name: SkillName::parse(name)?, body }));
        let skills = skills.collect::<Result<Vec<_>, IdError>>().map_err(|error| invalid(error.to_string()))?;
        let program = conversation.program.map(ProgramName::parse).transpose().map_err(|error| invalid(error.to_string()))?;
        let model = conversation.model.map(|model| ModelId::parse(model.model_id)).transpose().map_err(|error| invalid(error.to_string()))?;
        let spec = SpawnSpec { scarf: self.scarf(&input.station_id)?, garden, by: Hand::Person, program, credential: None, model, brief: None, skills };
        let id = self.records.spawn(spec).await.map_err(Refusal::from)?;
        let answer = SpawnAnswer { id: id.to_string(), fallback_from: None };
        self.records.name_at_start(&id, &input.display_name).await.map_err(Refusal::from)?;
        let cwd = conversation.cwd.map(PathBuf::from);
        let rest = move |this: Arc<Sessions>, in_line| async move {
            let turns = this.open(&id, cwd, StartedBy::Person, in_line).await?;
            if let Some(words) = conversation.prompt {
                prompted(turns.deliver(Delivery { words, from: Hand::Person, when: When::Queue, files: Vec::new() }).await)?;
            }
            Ok(())
        };
        self.in_line(rest).await.map(|()| answer)
    }

    /// C5's `Verb::Start`: a session of `scarf` standing in `garden`, started by the caller's
    /// hand, whose first words are `brief`; under the caller's key `once`, a start made again answers
    /// the session the key started and launches nothing.
    pub(crate) async fn start(&self, caller: &Caller, garden: GardenId, scarf: ScarfId, brief: Brief, once: Option<String>) -> Answer {
        let words = brief.text.clone();
        let started = async {
            let spec = SpawnSpec {
                scarf: self.scarf(scarf.as_str())?,
                garden,
                by: caller.who.clone(),
                program: None,
                credential: None,
                model: None,
                brief: Some(brief),
                skills: Vec::new(),
            };
            let id = match once {
                None => self.records.spawn(spec).await,
                Some(key) => match self.records.spawn_once(spec, &key).await {
                    Ok(Spawned::Started(id)) => Ok(id),
                    Ok(Spawned::Already(id)) => return Ok(id),
                    Err(refused) => Err(refused),
                },
            };
            let id = id.map_err(Refusal::from)?;
            let (from, at) = (caller.who.clone(), id.clone());
            let rest = move |this: Arc<Sessions>, in_line| async move {
                let turns = this.open(&at, None, started_by(&from), in_line).await?;
                prompted(turns.deliver(Delivery { words, from, when: When::Queue, files: Vec::new() }).await).map(drop)
            };
            self.in_line(rest).await?;
            Ok::<_, Refusal>(id)
        };
        match started.await {
            Ok(id) => Answer::Done(Done::new("started", id.as_str())),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// A hand-off's holder D20 started or revived: launched from its record, on its conversation
    /// when revived, its first words the work's brief, from the hand that handed it on.
    pub(crate) async fn take_up(&self, holder: &SessionId, brief: &Brief, from: &Hand, revived: bool) -> Result<(), Refusal> {
        let (holder, words, from) = (holder.clone(), brief.text.clone(), from.clone());
        let rest = move |this: Arc<Sessions>, in_line| async move {
            let by = started_by(&from);
            let turns = match revived {
                true => this.relaunched(&holder, by, in_line).await.map_err(launch_refused)?,
                false => this.open(&holder, None, by, in_line).await?,
            };
            prompted(turns.deliver(Delivery { words, from, when: When::Queue, files: Vec::new() }).await).map(drop)
        };
        self.in_line(rest).await
    }

    /// `rest`, a launch and what follows it, answered once it is done, or once its launch waits in
    /// line for memory: the rest then goes on by itself, and a refusal it meets is logged.
    async fn in_line<F>(&self, rest: impl FnOnce(Arc<Sessions>, oneshot::Sender<()>) -> F) -> Result<(), Refusal>
    where
        F: Future<Output = Result<(), Refusal>> + Send + 'static,
    {
        let Some(this) = self.this.upgrade() else { return Err(Refusal { kind: RefusalKind::Gone, why: "the daemon is stopping".to_owned() }) };
        let (tell, told) = oneshot::channel();
        let mut running = tokio::spawn(rest(this, tell));
        tokio::select! {
            ran = &mut running => ran.unwrap_or_else(|error| Err(Refusal { kind: RefusalKind::Unreachable, why: format!("the launch failed: {error}") })),
            Ok(()) = told => {
                tokio::spawn(async move {
                    if let Ok(Err(refusal)) = running.await {
                        tracing::warn!(why = refusal.why, "a session did not start after waiting for memory");
                    }
                });
                Ok(())
            }
        }
    }

    /// Whether session `s`'s program runs here.
    pub(crate) fn alive(&self, s: &SessionId) -> bool {
        lock(&self.live).contains_key(s)
    }

    /// Whether every command `program` runs reaches the gate. Its own asks are not enough: those it
    /// chooses to make.
    pub(crate) fn judges_every_command(&self, program: &ProgramName) -> bool {
        self.programs.get(program).is_some_and(|program| program.can().blocking_hook)
    }

    /// Whether session `s`'s launch waits for memory.
    pub(crate) fn waits_for_memory(&self, s: &SessionId) -> bool {
        lock(&self.waiting).contains_key(s)
    }

    /// D11 keeps that code Tendy `by` handed `holder` work in the garden both stand in, so `by` may
    /// end it while it rests.
    pub(crate) async fn handed(&self, holder: &SessionId, by: &Hand) -> Result<(), Refusal> {
        self.records.handed(holder, by).await.map_err(Refusal::from)
    }

    /// C5's `Verb::End`: D11 ends `session` for the hand that started it, or for a code Tendy that
    /// handed it work while it rests, and its conversation and credential go with it.
    pub(crate) async fn end(&self, caller: &Caller, session: &SessionId, why: String) -> Answer {
        let ended = self.records.cancel(&caller.who, session, why).await;
        self.closed(session, ended)
    }

    /// The person's delete: D11 ends the live session, whoever started it, and its conversation and
    /// credential go with it.
    /// shortcut: only a live session is deleted; an archived one waits on D11's sweep.
    pub(crate) async fn delete(&self, input: SessionsAbortInput) -> Result<Empty, Refusal> {
        let id = SessionId::parse(input.id.as_str()).map_err(|error| invalid(error.to_string()))?;
        let ended = self.records.end(&id, EndReason::Cancelled { by: Hand::Person, why: "the person deleted it".to_owned() }).await;
        match self.closed(&id, Ok(ended)) {
            Answer::Refused(refusal) => Err(refusal),
            Answer::Done(_) | Answer::Queued(_) => Ok(Empty {}),
        }
    }

    /// What D11's end of `session` answers; its conversation and credential go once it is archived.
    fn closed(&self, session: &SessionId, ended: Result<Ended, Refusal>) -> Answer {
        match ended {
            Ok(Ended::Archived { kept }) => {
                for each in &kept {
                    tracing::warn!(session = session.as_str(), why = each.why, "an ended session holds this until the next sweep");
                }
                self.close(session);
                Answer::Done(Done::new("ended", session.as_str()))
            }
            Ok(Ended::NotLive) => Answer::Refused(Refused::Ended(session.clone()).into()),
            Ok(Ended::Unwritten(why)) => Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("{session} was not archived: {why}") }),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// The person moves a session to the station that wears `station_id`: D11 records the scarf, so
    /// every call it makes after is that scarf's, and the board moving has its helper list the tools
    /// again. It hears so through D5, first in its next real turn; the change spends no turn of its own.
    /// shortcut: a move to another garden waits on a station naming its garden.
    pub(crate) async fn move_to(&self, input: SessionsMoveInput) -> Result<Empty, Refusal> {
        let id = SessionId::parse(input.id.as_str()).map_err(|error| invalid(error.to_string()))?;
        let scarf = self.scarf(&input.station_id)?;
        self.records.wear(&id, scarf.clone()).await.map_err(Refusal::from)?;
        self.publish();
        {
            let _launching = self.launching.lock().await;
            self.conversations.notify(&id, self.scarf_notice(&scarf)).await?;
        }
        self.relist(&id).await;
        Ok(Empty {})
    }

    /// A program that lists its tools only when it launches hears of new ones by launching again, on
    /// its conversation, spending no turn: at once when it rests, else when its turn ends, as a
    /// running one would be cut off. What its old list names that its scarf no longer picks is refused
    /// meanwhile. A launch that does not come leaves it resting, for words to wake.
    async fn relist(&self, id: &SessionId) {
        let Some(wears) = self.records.get(&SessionRef::from(id)).map(|view| view.scarf) else { return };
        let picks = self.wearable.get(&wears);
        let stale = lock(&self.live)
            .get(id)
            .filter(|live| !live.program.can().tools_list_changed && self.wearable.get(&live.launched_on) != picks)
            .map(|live| live.turns.clone());
        let Some(turns) = stale else { return };
        if !turns.let_go().await {
            return;
        }
        self.rested_now(id);
        if let Err(refusal) = self.relaunch_in_line(id.clone()).await {
            tracing::warn!(session = %id, why = refusal.why, "the session did not launch again on its new tools; words wake it");
        }
    }

    /// `id`'s program launches again from its record, waiting for memory behind the person's starts.
    async fn relaunch_in_line(&self, id: SessionId) -> Result<(), Refusal> {
        self.in_line(
            move |this: Arc<Sessions>, in_line| async move { this.relaunched(&id, StartedBy::Automatic, in_line).await.map(drop).map_err(launch_refused) },
        )
        .await
    }

    /// `id`'s program has ended: its pages stay for its record's reader.
    fn rested_now(&self, id: &SessionId) {
        let pages = lock(&self.live).remove(id).map(|live| live.turns.pages());
        lock(&self.rested).extend(pages.map(|pages| (id.clone(), pages)));
        self.publish();
    }

    /// What `scarf` means to the session that now wears it.
    fn scarf_notice(&self, scarf: &ScarfId) -> String {
        let tools = self.wearable.get(scarf).map_or_else(Vec::new, |tools| tools.iter().map(mcp_name).collect());
        let tools = match tools.as_slice() {
            [] => "It has no Tend tools".to_owned(),
            tools => format!("Tend answers these tools for it: {}", tools.join(", ")),
        };
        format!(
            "The person changed your scarf: you wear the {scarf} scarf now, and that is your role. {tools}. Any other Tend tool on your list is refused, and every call you make is judged as this scarf."
        )
    }

    /// The person rests a session: its running turn stops and its program ends, and its record and
    /// conversation stay for a revive.
    pub(crate) async fn rest(&self, input: SessionsRestInput) -> Result<Empty, Refusal> {
        let id = SessionId::parse(input.id.as_str()).map_err(|error| invalid(error.to_string()))?;
        let turns = self.turns(id.as_str())?;
        if lock(&self.live).get(&id).is_some_and(|live| live.working) {
            lock(&self.cut_off).insert(id.clone());
        }
        turns.rest(Hand::Person).await;
        self.rested_now(&id);
        Ok(Empty {})
    }

    /// The person revives a resting session: its program launches again on its conversation, from
    /// its record, and no turn starts but for the words it held, or for `continue` when its rest cut
    /// a turn off, which tells it to carry on.
    /// shortcut: `refresh` and `expectedInputRevision` are not read, until D5 counts input revisions.
    pub(crate) async fn revive(&self, input: SessionsReviveInput) -> Result<Empty, Refusal> {
        let id = SessionId::parse(input.id.as_str()).map_err(|error| invalid(error.to_string()))?;
        if lock(&self.live).contains_key(&id) {
            return Err(invalid(format!("{id} is not resting; nothing to revive")));
        }
        let cut_off = lock(&self.cut_off).remove(&id);
        let rest = move |this: Arc<Sessions>, in_line| async move {
            let turns = this.relaunched(&id, StartedBy::Person, in_line).await.map_err(launch_refused)?;
            match cut_off && input.then == SessionsReviveInputThen::Continue {
                true => {
                    prompted(turns.deliver(Delivery { words: CONTINUE.to_owned(), from: Hand::Tend, when: When::Queue, files: Vec::new() }).await).map(drop)
                }
                false => {
                    turns.resume(Hand::Person).await;
                    Ok(())
                }
            }
        };
        self.in_line(rest).await.map(|()| Empty {})
    }

    /// Answers once the session here is alive, running a turn or resting, as D11's roster has it, or
    /// `Timeout` once `timeoutMs` passes on the world's clock; a session that ends meanwhile is `Gone`.
    /// shortcut: `gone` and a message wait on D11's end (slice 4) and D5's revisions.
    pub(crate) async fn awaited(&self, input: SessionsAwaitInput) -> Result<SessionAwaitAnswer, Refusal> {
        let Some(session) = input.session else { return Err(unwired("awaiting a message waits on D5's revisions")) };
        let (state, reached): (SessionAwaitState, fn(&WorkState) -> bool) = match session.until {
            SessionsAwaitInputSessionUntil::Alive => (SessionAwaitState::Alive, |_| true),
            SessionsAwaitInputSessionUntil::Running => {
                (SessionAwaitState::Running, |state| matches!(state, WorkState::Working { .. } | WorkState::Stalled { .. }))
            }
            SessionsAwaitInputSessionUntil::Resting => (SessionAwaitState::Resting, |state| matches!(state, WorkState::Idle | WorkState::Done { .. })),
            SessionsAwaitInputSessionUntil::Gone => return Err(unwired("awaiting a session's end waits on D11's end")),
        };
        let mut roster = self.records.watch();
        let held = roster.borrow().clone();
        let Some(id) = SessionId::parse(session.id.as_str()).ok().filter(|id| held.get(id).is_some()) else {
            let closest = closest(&session.id, held.entries.iter().map(|entry| entry.id.as_str()));
            return Err(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no session {}", session.id) });
        };
        let reaches = async {
            loop {
                match roster.borrow_and_update().get(&id).map(|entry| reached(&entry.state)) {
                    None => return Err(Refusal { kind: RefusalKind::Gone, why: format!("{id} ended before it was {state:?}") }),
                    Some(true) => return Ok(SessionAwaitAnswer::Session { state }),
                    Some(false) => {}
                }
                if roster.changed().await.is_err() {
                    return Err(Refusal { kind: RefusalKind::Gone, why: "the daemon's sessions stopped".to_owned() });
                }
            }
        };
        let Some(ms) = input.timeout_ms else { return reaches.await };
        let ms = ms.as_u64().ok_or_else(|| invalid(format!("timeoutMs is a whole number of milliseconds, not {ms}")))?;
        let timeout = self.world.timers.sleep_until(self.world.clock.now() + Duration::from_millis(ms));
        tokio::select! {
            reached = reaches => reached,
            () = timeout => Ok(SessionAwaitAnswer::Timeout {}),
        }
    }

    /// The person's Stop: the running turn stops, and D5 holds what comes next until they continue.
    pub(crate) async fn abort(&self, input: SessionsAbortInput) -> Result<Empty, Refusal> {
        self.turns(&input.id)?.stop(Hand::Person).await;
        Ok(Empty {})
    }

    /// Launches the session D11 recorded as `id`, in the worktree its spawn checked out, on the
    /// route D11 resolved for it; a launch refused ends that record.
    async fn open(&self, id: &SessionId, cwd: Option<PathBuf>, by: StartedBy, in_line: oneshot::Sender<()>) -> Result<Turns, Refusal> {
        let opened = async {
            let Some(view) = self.records.get(&SessionRef::from(id)) else {
                return Err(Refusal { kind: RefusalKind::Gone, why: format!("{id} ended as it started") });
            };
            self.launch(view, cwd, None, by, in_line).await.map_err(launch_refused)
        };
        let opened = opened.await;
        if let Err(refusal) = &opened {
            self.records.end(id, EndReason::Quit { last_words: Some(refusal.why.clone()) }).await;
        }
        opened
    }

    /// Launches the session `view` reads, in the launch folder its record names, on its route, with
    /// the skills it was spawned with, working in the worktree it holds, else in `cwd`, else in a folder
    /// of its own.
    /// A session already running answers its own conversation and launches nothing. A rested one gets
    /// the words it held before any that woke it. Before it launches, it waits in the machine's memory
    /// line for what its program uses, ranked `by` who it is for; `in_line` hears once if it waits.
    async fn launch(
        &self,
        view: SessionView,
        cwd: Option<PathBuf>,
        resume: Option<Resume>,
        by: StartedBy,
        in_line: oneshot::Sender<()>,
    ) -> Result<Turns, LaunchRefusal> {
        if let Some(live) = lock(&self.live).get(&view.id) {
            return Ok(live.turns.clone());
        }
        let waiting = Waiting { sessions: self, id: &view.id };
        let admitted = self
            .machines
            .wait(view.id.as_str(), view.route.program.as_str(), by, || {
                lock(&self.waiting).insert(view.id.clone(), self.world.clock.wall());
                self.publish();
                let _ = in_line.send(());
            })
            .await;
        drop(waiting);
        let _launching = self.launching.lock().await;
        if let Some(live) = lock(&self.live).get(&view.id) {
            return Ok(live.turns.clone());
        }
        if self.records.ended(&SessionRef::from(&view.id)) {
            return Err(LaunchRefusal::Missing(format!("{} ended while its launch waited", view.id)));
        }
        let launched_on = self.records.get(&SessionRef::from(&view.id)).map_or(view.scarf.clone(), |now| now.scarf);
        let credential = self.world.ids.mint().to_string();
        let program = self.programs.get(&view.route.program).cloned();
        let program = program.ok_or_else(|| LaunchRefusal::Missing(format!("{} does not run in this daemon", view.route.program)))?;
        let cwd = match view.worktree().map(|wt| wt.path.clone()).or(cwd) {
            Some(cwd) => cwd,
            None => {
                let own = self.work.join(view.id.as_str());
                let made = self.world.files.create_dir_all(&own).await;
                made.map_err(|error| LaunchRefusal::Missing(format!("{} could not be made to work in: {error}", own.display())))?;
                own
            }
        };
        let plan = LaunchPlan { resume, ..self.plan(&view, &credential, program.as_ref(), cwd.clone(), view.route.clone()) };
        if let Some(shares) = &self.shares
            && let Some(share) = self.machines.memory().await.and_then(|facts| Some(Share::of(facts.total_bytes.as_u64()?, facts.floor_bytes.as_u64()?)))
        {
            shares.expect(&view.id, &cwd, share).await;
        }
        let gave_up = self.world.clock.now() + LAUNCH_LIMIT;
        let launched = tokio::select! {
            running = program.launch(plan) => running,
            () = self.world.timers.sleep_until(gave_up) => {
                Err(LaunchRefusal::Missing(format!("{} did not start within {} seconds", program.name(), LAUNCH_LIMIT.as_secs())))
            }
        };
        if let Some(shares) = &self.shares {
            shares.running(&view.id, launched.as_ref().ok().and_then(|running| running.pid())).await;
        }
        let running = launched?;
        admitted.running(running.pid());
        let turns = self.conversations.start(view.id.clone(), running).await;
        lock(&self.rested).remove(&view.id);
        lock(&self.live).insert(view.id.clone(), Live { program, cwd, credential, turns: turns.clone(), working: false, launched_on });
        self.publish();
        Ok(turns)
    }

    /// What `program` launches with for the session `view` reads, on `route`, working in `cwd`.
    fn plan(&self, view: &SessionView, credential: &str, program: &dyn Program, cwd: PathBuf, route: Route) -> LaunchPlan {
        let env = BTreeMap::from([(CREDENTIAL.to_owned(), credential.to_owned())]);
        let socket = self.socket.display().to_string();
        let helper = |job: &str| (self.helper.clone(), vec![job.to_owned(), "--socket".to_owned(), socket.clone()]);
        let (command, args) = helper("mcp");
        let mcp = McpServer { command, args, env: env.clone() };
        let hook = program.can().gated().then(|| {
            let (command, args) = helper("hook");
            Hook { command, args, env }
        });
        let mut guidance = Guidance::tend();
        guidance.items.extend(self.home_tendy.as_ref().filter(|_| self.tends_home(view)).map(|home| home.brief.text.clone()));
        LaunchPlan {
            declared: crate::declared::declared(&self.settings, &self.garden),
            cwd,
            folder: view.launch.clone(),
            guidance,
            skills: view.skills.clone(),
            route,
            mcp,
            hook,
            resume: None,
        }
    }

    /// The running session `s`'s program relaunched on `to`, in the folder it works in, with its
    /// launch folder, skills and helper credential: the conversation goes on there.
    /// shortcut: the new program waits in no memory line and joins no memory share.
    async fn switched(&self, s: &SessionId, to: Route) -> Result<Box<dyn Running>, LaunchRefusal> {
        let live = lock(&self.live).get(s).map(|live| (live.cwd.clone(), live.credential.clone()));
        let (cwd, credential) = live.ok_or_else(|| LaunchRefusal::Missing(format!("{s} runs no program here to switch")))?;
        let view = self.records.get(&SessionRef::from(s)).ok_or_else(|| LaunchRefusal::Missing(format!("{s} has no record")))?;
        let program = self.programs.get(&to.program).cloned();
        let program = program.ok_or_else(|| LaunchRefusal::Missing(format!("{} does not run in this daemon", to.program)))?;
        program.launch(self.plan(&view, &credential, program.as_ref(), cwd, to)).await
    }

    /// Lets an ended session's conversation and credential go.
    fn close(&self, id: &SessionId) {
        if let Some(shares) = &self.shares {
            shares.ended(id);
        }
        lock(&self.live).remove(id);
        lock(&self.rested).remove(id);
        lock(&self.read_back).remove(id);
        lock(&self.cut_off).remove(id);
        self.publish();
    }

    /// The pages of session `id`, running here or rested here.
    async fn pages(&self, id: &str) -> Result<Pages, Refusal> {
        let unknown = match self.turns(id) {
            Ok(turns) => return Ok(turns.pages()),
            Err(unknown) => unknown,
        };
        let Some(session) = SessionId::parse(id).ok().filter(|session| self.records.get(&SessionRef::from(session)).is_some_and(|view| view.ended.is_none()))
        else {
            return Err(unknown);
        };
        if let Some(pages) = lock(&self.rested).get(&session) {
            return Ok(pages.clone());
        }
        let pages = self.conversations.rows(&session).await;
        Ok(lock(&self.rested).entry(session).or_insert(pages).clone())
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
        let turns = match self.turns(&input.id) {
            Ok(turns) => turns,
            Err(unknown) => self.woken(&input.id, unknown).await?,
        };
        let files = self.claimed(&input.id, input.attachments.unwrap_or_default()).await?;
        let turn = prompted(turns.deliver(Delivery { words: input.message, from: Hand::Person, when, files }).await)?;
        Ok(ConversationPromptAnswer { turn })
    }

    /// Moves the files words carry into the conversation's folder.
    async fn claimed(&self, id: &str, files: Vec<SessionsPromptInputAttachmentsItem>) -> Result<Vec<AttachedFile>, Refusal> {
        if files.is_empty() {
            return Ok(Vec::new());
        }
        let session = SessionId::parse(id).map_err(|error| invalid(error.to_string()))?;
        let into = self.conversations.folder(&session).join("files");
        let mut claimed = Vec::with_capacity(files.len());
        for file in files {
            let held = self.uploads.claim(&file.id, &into).await?;
            claimed.push(AttachedFile { name: held.name, mime_type: held.mime_type, size_bytes: held.size_bytes, path: held.path });
        }
        Ok(claimed)
    }

    /// Files on their way into this machine's conversations.
    pub(crate) fn uploads(&self) -> &Uploads {
        &self.uploads
    }

    /// The conversation of session `id` resting here, revived on its conversation by words for it;
    /// `unknown` when D11 holds no live session `id`.
    /// shortcut: the person's words wait with its launch while it waits for memory, rather than going out
    /// once it is admitted, until a prompt answers `queued` once its launch is in line.
    async fn woken(&self, id: &str, unknown: Refusal) -> Result<Turns, Refusal> {
        let Ok(at) = SessionId::parse(id).map(|id| SessionRef::from(&id)) else { return Err(unknown) };
        let Some(view) = self.records.get(&at).filter(|_| !self.records.ended(&at)) else { return Err(unknown) };
        if self.tends_home(&view) {
            self.records.route_anew(&view.id).await.map_err(Refusal::from)?;
        }
        let Some(view) = self.records.get(&at) else { return Err(unknown) };
        let resume = view.resume.clone().map(Resume::Continue);
        self.launch(view, None, resume, StartedBy::Person, oneshot::channel().0).await.map_err(launch_refused)
    }

    /// Tend's own `words` to session `id`, into the turn the person's words just started, as
    /// Tend's and never as theirs.
    pub(crate) async fn tell(&self, id: &str, words: String) -> Result<(), Refusal> {
        prompted(self.turns(id)?.deliver(Delivery { words, from: Hand::Tend, when: When::Steer, files: Vec::new() }).await).map(drop)
    }

    pub(crate) async fn recall(&self, input: SessionsAbortInput) -> Result<ConversationRecallAnswer, Refusal> {
        let stopped = self.turns(&input.id)?.stop(Hand::Person).await;
        let withdrawn = stopped.withdrawn.into_iter().map(|message| ConversationWithdrawn { message, recall: None, attachments: Vec::new() }).collect();
        Ok(ConversationRecallAnswer { stopping: stopped.stopping, withdrawn })
    }

    pub(crate) async fn transcript(&self, input: &SessionsTranscriptInput) -> Result<SessionsTranscriptAnswer, Refusal> {
        let row = input.cursor.as_deref().map(str::parse::<usize>).transpose().map_err(|error| invalid(format!("a cursor is a row number: {error}")))?;
        let cursor = match (&input.read, row) {
            (Some(SessionsTranscriptInputRead::Content), _) => return Err(invalid("reading a message's content waits on D26")),
            (Some(SessionsTranscriptInputRead::Older), Some(row)) => Cursor::Before(row),
            (Some(SessionsTranscriptInputRead::Newer), Some(row)) => Cursor::After(row),
            _ => Cursor::Recent,
        };
        let working = SessionId::parse(input.id.as_str()).ok().is_some_and(|id| lock(&self.live).get(&id).is_some_and(|live| live.working));
        let page = self.pages(&input.id).await?.page(cursor);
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

    /// Reads back, once each, the pages of the resting sessions in `unread` no daemon here read yet,
    /// so the board shows their last line, then shows the board again.
    fn read_back(&self, unread: Vec<SessionId>) {
        let fresh: Vec<SessionId> = {
            let mut asked = lock(&self.read_back);
            unread.into_iter().filter(|id| asked.insert(id.clone())).collect()
        };
        let Some(sessions) = self.this.upgrade().filter(|_| !fresh.is_empty()) else { return };
        tokio::spawn(async move {
            for id in fresh {
                let _read = sessions.pages(id.as_str()).await;
            }
            sessions.publish();
        });
    }

    /// Shows `rows`, the rows each linked machine draws for its own sessions, beside the ones here.
    pub(crate) fn show_far(&self, rows: Vec<crate::lookup::FarRow>) {
        *lock(&self.far) = rows;
        self.publish();
    }

    /// The board the app follows: Home, then each garden a session is in, with the sessions here
    /// and then each linked machine's.
    /// shortcut: the board is today's station-shaped stream the POC app decodes, until A2 fills
    /// C2's garden board from D21; a garden with no session is not on it.
    pub(crate) fn publish(&self) {
        let waiting = lock(&self.waiting).clone();
        let row = |view: &SessionView, program: ProgramName, status: Option<&str>, last_line: Option<String>| {
            let memory = waiting.get(&view.id).map(|since| json!({ "since": since }));
            json!({
                "id": view.id, "callsign": view.callsign, "displayName": view.display_name, "subtitle": null, "alive": status.is_some(),
                "machine": self.machine.to_string(), "lastLine": last_line,
                "conversation": { "status": status.unwrap_or("idle"), "revision": 0, "epoch": 0, "program": program, "statusLine": null, "question": null, "waitingForMemory": memory },
            })
        };
        let live = lock(&self.live);
        let rested = lock(&self.rested).clone();
        let roster = self.records.watch().borrow().clone();
        let mut gardens: BTreeMap<String, Vec<Value>> = BTreeMap::new();
        for (id, live) in live.iter() {
            let Some(view) = self.records.get(&SessionRef::from(id)) else { continue };
            let status = if live.working { "running" } else { "idle" };
            gardens.entry(view.garden.to_string()).or_default().push(row(&view, live.program.name(), Some(status), live.turns.pages().last_line()));
        }
        let mut unread = Vec::new();
        let resting = roster.entries.iter().filter(|entry| entry.host == self.machine && !live.contains_key(&entry.id));
        for entry in resting {
            let Some(view) = self.records.get(&SessionRef::from(&entry.id)) else { continue };
            let pages = rested.get(&entry.id);
            if pages.is_none() {
                unread.push(entry.id.clone());
            }
            gardens.entry(entry.garden.to_string()).or_default().push(row(&view, view.route.program.clone(), None, pages.and_then(Pages::last_line)));
        }
        drop(live);
        self.read_back(unread);
        for (garden, far) in lock(&self.far).iter() {
            gardens.entry(garden.to_string()).or_default().push(far.clone());
        }
        let home = gardens.remove(self.garden.as_str()).unwrap_or_default();
        let station = |id: &str, shown: &[Value]| json!({ "id": id, "title": id, "sessions": shown, "boards": {}, "draw": null, "frame": null });
        let stations: Vec<Value> = std::iter::once(station(self.garden.as_str(), &home)).chain(gardens.iter().map(|(id, shown)| station(id, shown))).collect();
        self.board.send_modify(|board| {
            board.revision += 1;
            board.rows = Value::Array(stations);
        });
    }
}

/// The scarves an agent can wear, each with the tools it picks: every compiled scarf that is not
/// code-only.
pub(crate) fn wearable(parts: &Parts) -> BTreeMap<ScarfId, Vec<ToolId>> {
    parts.scarves.iter().filter(|scarf| !scarf.code_only).map(|scarf| (scarf.id.clone(), scarf.tools.clone())).collect()
}

/// A launch its program refused, in C2's words.
fn launch_refused(refused: LaunchRefusal) -> Refusal {
    match refused {
        LaunchRefusal::Missing(why) => Refusal { kind: RefusalKind::Unreachable, why },
        LaunchRefusal::Invalid(why) => invalid(why),
    }
}

/// The board before any session is on it. It starts at the clock, past every revision an earlier
/// daemon here gave, so whoever follows this machine across a restart takes its frames.
pub(crate) fn empty_board(w: &World) -> watch::Sender<Snapshot> {
    let revision = u64::try_from(w.clock.wall().as_millisecond()).unwrap_or(0);
    watch::Sender::new(Snapshot { revision, rows: json!([]) })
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
        let program = match &event {
            TurnEvent::Switched(to) => sessions.programs.get(&to.program).cloned(),
            _ => None,
        };
        let working = match &event {
            TurnEvent::Started => Some(true),
            TurnEvent::Ended | TurnEvent::Stopped(_) => Some(false),
            TurnEvent::Switched(_) => None,
            _ => continue,
        };
        if let Some(live) = lock(&sessions.live).get_mut(&id) {
            live.working = working.unwrap_or(live.working);
            live.program = program.unwrap_or_else(|| live.program.clone());
        }
        sessions.publish();
        if matches!(event, TurnEvent::Ended) {
            tokio::spawn(async move { sessions.relist(&id).await });
        }
    }
}

/// Removes each folder of its own a session worked in once D11's roster no longer holds it: at the
/// start every folder no live session holds, the sessions that ended while the daemon was down,
/// then the folder of each session that leaves the roster, once its conversation here is closed: a
/// session ended with its planter or its garden stops its program too.
async fn clear_work(sessions: Weak<Sessions>, mut roster: watch::Receiver<Arc<tend_sdk::Roster>>) {
    let mut before = roster.borrow_and_update().clone();
    let mut gone = match sessions.upgrade() {
        Some(held) => held.world.files.list(&held.work).await.unwrap_or_default(),
        None => return,
    };
    gone.retain(|folder| !folder.file_name().and_then(|name| SessionId::parse(name.to_str()?).ok()).is_some_and(|id| before.get(&id).is_some()));
    loop {
        let Some(held) = sessions.upgrade() else { return };
        for folder in gone.drain(..) {
            if let Err(error) = held.world.files.remove(&folder).await {
                tracing::warn!(folder = %folder.display(), %error, "an ended session's own folder stayed");
            }
        }
        let work = held.work.clone();
        drop(held);
        if roster.changed().await.is_err() {
            return;
        }
        let now = roster.borrow_and_update().clone();
        let ended: Vec<&SessionId> = before.entries.iter().map(|entry| &entry.id).filter(|id| now.get(id).is_none()).collect();
        if let Some(held) = sessions.upgrade() {
            ended.iter().filter(|id| held.alive(id)).for_each(|id| held.close(id));
        }
        gone = ended.into_iter().map(|id| work.join(id.as_str())).collect();
        before = now;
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

/// D32's relaunch, and the person's revive: the session's program launches again from its record,
/// in its launch folder, with its skills, in the worktree it holds, continuing the conversation its
/// program last named.
/// shortcut: a spawn's own `cwd` is not kept, so a session that holds no worktree relaunches in the
/// data folder, until an app spawn names a folder of its own.
/// A relaunch Tend makes on its own waits for memory behind the person's starts, and answers once
/// it is in line.
/// How long a program may take to start. One launches at a time, so a program that never answers
/// must not hold up every other start, or a daemon's boot.
const LAUNCH_LIMIT: Duration = Duration::from_secs(30);

impl Relaunch for Sessions {
    /// Brings a session's program back. The Home Tendy, resting, stays without one: it launches when
    /// the person's words reach it, so an idle Home runs nothing.
    fn relaunch(&self, s: &SessionId) -> BoxFuture<'_, Result<(), LaunchRefusal>> {
        let s = s.clone();
        Box::pin(async move {
            let view = self.records.get(&SessionRef::from(&s));
            if view.is_some_and(|view| self.tends_home(&view) && view.stopped_from == Some(tend_sessions::SessionState::Resting)) {
                return Ok(());
            }
            self.relaunch_in_line(s).await.map_err(|refusal| LaunchRefusal::Missing(refusal.why))
        })
    }
}

impl Sessions {
    async fn relaunched(&self, s: &SessionId, by: StartedBy, in_line: oneshot::Sender<()>) -> Result<Turns, LaunchRefusal> {
        let view = self.records.get(&SessionRef::from(s)).ok_or_else(|| LaunchRefusal::Missing(format!("{s} has no record")))?;
        let resume = view.resume.clone().map(Resume::Continue);
        self.launch(view, None, resume, by, in_line).await
    }
}

/// Who a start is for: one a judgment Tend makes waits on goes ahead of everything, then the
/// person's.
fn started_by(hand: &Hand) -> StartedBy {
    match hand {
        Hand::Tend => StartedBy::Blocking,
        Hand::Person => StartedBy::Person,
        Hand::Session(_) | Hand::Tendy(_) | Hand::Machine(_) => StartedBy::Automatic,
    }
}

/// A launch waiting for memory, shown so on the board until it goes or is given up.
struct Waiting<'a> {
    sessions: &'a Sessions,
    id: &'a SessionId,
}

impl Drop for Waiting<'_> {
    fn drop(&mut self) {
        if lock(&self.sessions.waiting).remove(self.id).is_some() {
            self.sessions.publish();
        }
    }
}

/// D5's launcher for a switch: the launcher here relaunches the session from its own launch, once
/// it is served.
#[derive(Default)]
pub(crate) struct Switcher(OnceLock<Weak<Sessions>>);

impl Switcher {
    pub(crate) fn serve(&self, sessions: &Arc<Sessions>) {
        let _ = self.0.set(Arc::downgrade(sessions));
    }
}

impl Launcher for Switcher {
    fn launch(&self, s: &SessionId, to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        let s = s.clone();
        Box::pin(async move {
            let sessions = self.0.get().and_then(Weak::upgrade);
            let sessions = sessions.ok_or_else(|| LaunchRefusal::Missing("the daemon's sessions are not up yet".to_owned()))?;
            sessions.switched(&s, to).await
        })
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use std::path::Path;

    use tend_programs::{Capabilities, FakeProgram, Step};
    use tend_repo::FakeRepo;
    use tend_state::Writer;
    use tend_wire::r#gen::types::{SessionsAwaitInputSession, SessionsSpawnInputConversation};
    use tend_world::{FakeWorld, Script};

    use tend_repo::Remote;

    #[test]
    fn a_relative_path_the_hook_names_from_outside_the_sessions_folder_is_unread() {
        let launched = PathBuf::from("/work");
        let write = |subject: &str| OwnCall::Tool { kind: CallKind::Edit, subject: Some(subject.to_owned()) };
        let subject = |gated: Gated| match gated {
            Gated::Program { subject, cwd, .. } => (subject, cwd),
            other => panic!("{other:?}"),
        };
        let at = |read, cwd| subject(gated_in(read, "Write", Value::Null, cwd, launched.clone()));

        assert_eq!(at(write("a.txt"), Some("/work/src")), (Some("a.txt".to_owned()), PathBuf::from("/work/src")));
        assert_eq!(at(write("a.txt"), None), (Some("a.txt".to_owned()), launched.clone()));
        assert_eq!(at(write("a.txt"), Some("/elsewhere")), (None, launched.clone()));
        assert_eq!(at(write("a.txt"), Some("/work/../elsewhere")), (None, launched.clone()));
        assert_eq!(at(write("/work/a.txt"), Some("/elsewhere")), (Some("/work/a.txt".to_owned()), launched.clone()));
        let other = OwnCall::Tool { kind: CallKind::Other, subject: Some("Task {}".to_owned()) };
        assert_eq!(at(other, Some("/elsewhere")), (Some("Task {}".to_owned()), launched.clone()));
    }
    use tend_sessions::Holding;
    use tend_settings::Settings;
    use tend_wire::next::SettingId;

    use super::*;
    use crate::{TakeLanes, opened, own_sign_ins, records_on, tracer};

    /// Sessions on a fake program, which tells what it was launched with, kept by D11.
    async fn spawning() -> (Arc<Sessions>, Arc<FakeProgram>) {
        let (sessions, program, _, _) = spawning_with(Capabilities::default()).await;
        (sessions, program)
    }

    /// Sessions on a fake program that `can`, on a fake world the test scripts.
    async fn spawning_with(can: Capabilities) -> (Arc<Sessions>, Arc<FakeProgram>, FakeWorld, Arc<Settings>) {
        let fake = World::fake();
        let w = fake.world.clone();
        let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), can, w.clone()));
        let no_lanes: TakeLanes = Box::new(|| Ok(Box::pin(futures::stream::empty())));
        let repo = FakeRepo::default();
        repo.serve(&Remote::parse(REPOSITORY).unwrap());
        let parts = tracer::parts("test", MachineId::parse("mac").unwrap(), vec![program.clone()], PathBuf::from("/helper"), Arc::new(repo), no_lanes).unwrap();
        let install = Install::under(Path::new("/tend"));
        let (state, _) = Writer::open(&install.state_dir(), &w).await.unwrap();
        let state = Arc::new(state);
        let settings = Arc::new(Settings::new(state.clone(), &parts.toolsets, &parts.scarves).unwrap());
        (launcher(&w, &install, &parts, state, &settings).await, program, fake, settings)
    }

    /// R2's launcher on `parts`, composed over `state` as the daemon composes it.
    async fn launcher(w: &World, install: &Install, parts: &Parts, state: Arc<Writer>, settings: &Arc<Settings>) -> Arc<Sessions> {
        let opened = opened(w, install, own_sign_ins(parts), parts.programs.clone()).await.unwrap();
        let (conversations, records, switcher) = records_on(w, install, opened, parts, state, settings);
        let machines = Arc::new(Machines::new(w.clone(), install.clone(), watch::channel(BTreeMap::new()).0));
        let sessions = Sessions::new(w.clone(), install, parts, conversations, Arc::new(records), empty_board(w), machines, settings.clone());
        switcher.serve(&sessions);
        sessions
    }

    /// A program whose launch never answers.
    struct NeverStarts(Arc<FakeProgram>);

    impl tend_programs::Program for NeverStarts {
        fn name(&self) -> tend_programs::ProgramName {
            self.0.name()
        }

        fn can(&self) -> Capabilities {
            self.0.can()
        }

        fn launch(&self, _plan: tend_programs::LaunchPlan) -> BoxFuture<'_, Result<Box<dyn tend_programs::Running>, LaunchRefusal>> {
            Box::pin(std::future::pending())
        }

        fn translate(&self, message: &str) -> Vec<tend_programs::ProgramEvent> {
            self.0.translate(message)
        }
    }

    #[tokio::test]
    async fn a_program_that_never_answers_its_launch_is_refused_past_the_limit_and_the_next_start_goes_on() {
        let fake = World::fake();
        let w = fake.world.clone();
        let program = Arc::new(NeverStarts(Arc::new(FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), w.clone()))));
        let no_lanes: TakeLanes = Box::new(|| Ok(Box::pin(futures::stream::empty())));
        let parts =
            tracer::parts("test", MachineId::parse("mac").unwrap(), vec![program], PathBuf::from("/helper"), Arc::new(FakeRepo::default()), no_lanes).unwrap();
        let install = Install::under(Path::new("/tend"));
        let state = Arc::new(Writer::open(&install.state_dir(), &w).await.unwrap().0);
        let settings = Arc::new(Settings::new(state.clone(), &parts.toolsets, &parts.scarves).unwrap());
        let sessions = launcher(&w, &install, &parts, state, &settings).await;

        let (first, second) = (sessions.clone(), sessions.clone());
        let first = tokio::spawn(async move { first.spawn(on("builder", None)).await });
        let second = tokio::spawn(async move { second.spawn(on("builder", None)).await });
        for _ in 0..4 {
            for _ in 0..200 {
                tokio::task::yield_now().await;
            }
            fake.clock.advance(LAUNCH_LIMIT);
        }

        for started in [first.await.unwrap(), second.await.unwrap()] {
            let refused = started.expect_err("a launch that never answered was started");
            assert!(refused.why.contains("did not start within"), "{}", refused.why);
        }
    }

    #[tokio::test]
    async fn a_switch_relaunches_the_session_on_the_program_its_route_names_from_its_own_launch() {
        let fake = World::fake();
        let w = fake.world.clone();
        let program = |name: &str| Arc::new(FakeProgram::new(name.parse().unwrap(), Capabilities::default(), w.clone()));
        let (claude, pi) = (program("claude-code"), program("pi"));
        let programs: Vec<Arc<dyn Program>> = vec![claude.clone(), pi.clone()];
        let no_lanes: TakeLanes = Box::new(|| Ok(Box::pin(futures::stream::empty())));
        let parts =
            tracer::parts("test", MachineId::parse("mac").unwrap(), programs, PathBuf::from("/helper"), Arc::new(FakeRepo::default()), no_lanes).unwrap();
        let install = Install::under(Path::new("/tend"));
        let state = Arc::new(Writer::open(&install.state_dir(), &w).await.unwrap().0);
        let settings = Arc::new(Settings::new(state.clone(), &parts.toolsets, &parts.scarves).unwrap());
        let sessions = launcher(&w, &install, &parts, state, &settings).await;
        let id = spawned(&sessions, on("builder", None)).await;
        let to = Route { program: ProgramName::from_static("pi"), credential: tend_programs::Credential::Own, model: None, effort: None };

        let switched = sessions.conversations.switch(&id, to.clone()).await;

        assert_eq!(switched, Ok(()), "the switch the person asked for did not settle");
        let (was, now) = (claude.launches().remove(0), pi.launches().remove(0));
        assert_eq!(
            (now.cwd, now.folder, now.skills, now.mcp.env),
            (was.cwd, was.folder, was.skills, was.mcp.env),
            "the switch launched apart from the session"
        );
        assert_eq!(now.route, to);
        for _ in 0..50 {
            tokio::task::yield_now().await;
        }
        assert_eq!(lock(&sessions.live).get(&id).map(|live| live.program.name()), Some(to.program), "the board still names the program it left");
    }

    #[tokio::test]
    async fn a_switch_to_a_program_this_daemon_does_not_run_is_refused_and_the_session_stays() {
        let (sessions, claude) = spawning().await;
        let id = spawned(&sessions, on("builder", None)).await;
        let to = Route { program: ProgramName::from_static("codex"), credential: tend_programs::Credential::Own, model: None, effort: None };

        let refused = sessions.conversations.switch(&id, to).await.expect_err("a switch to a program that is not here settled");

        assert!(refused.why.contains("codex does not run in this daemon"), "{}", refused.why);
        assert_eq!(claude.launches().len(), 1);
        assert_eq!(lock(&sessions.live).get(&id).map(|live| live.program.name()), Some(ProgramName::from_static("claude-code")));
    }

    #[tokio::test]
    async fn a_spawn_naming_a_seat_is_refused_in_words_and_starts_nothing() {
        let (sessions, claude) = spawning().await;
        let seated = SessionsSpawnInput {
            conversation: on("builder", None).conversation.map(|c| SessionsSpawnInputConversation { seat: Some("front".to_owned()), ..c }),
            ..on("builder", None)
        };

        let refused = sessions.spawn(seated).await.expect_err("a seat was taken");

        assert_eq!((refused.kind, refused.why.as_str()), (RefusalKind::Invalid, "Seats are not in the Rust app yet"));
        assert!(claude.launches().is_empty());
        assert!(sessions.records.watch().borrow().entries.is_empty(), "a refused seat left a session behind");
    }

    #[tokio::test]
    async fn a_session_naming_no_program_starts_on_the_route_homes_agents_setting_shows_until_home_names_another() {
        let fake = World::fake();
        let w = fake.world.clone();
        let program = |name: &str| Arc::new(FakeProgram::new(name.parse().unwrap(), Capabilities::default(), w.clone()));
        let (claude, pi) = (program("claude-code"), program("pi"));
        let programs: Vec<Arc<dyn Program>> = vec![claude.clone(), pi.clone()];
        let no_lanes: TakeLanes = Box::new(|| Ok(Box::pin(futures::stream::empty())));
        let parts =
            tracer::parts("test", MachineId::parse("mac").unwrap(), programs, PathBuf::from("/helper"), Arc::new(FakeRepo::default()), no_lanes).unwrap();
        let install = Install::under(Path::new("/tend"));
        let state = Arc::new(Writer::open(&install.state_dir(), &w).await.unwrap().0);
        let settings = Arc::new(Settings::new(state.clone(), &parts.toolsets, &parts.scarves).unwrap());
        let unnamed = || SessionsSpawnInput {
            conversation: on("builder", None).conversation.map(|c| SessionsSpawnInputConversation { program: None, ..c }),
            ..on("builder", None)
        };
        let ladder = SettingId::from_static(crate::AGENTS);

        let shown = settings.list(&tend_settings::Scope::Home).into_iter().find(|setting| setting.id == ladder).map(|setting| setting.value);
        spawned(&*launcher(&w, &install, &parts, state.clone(), &settings).await, unnamed()).await;
        let chose = settings.write(tend_settings::Scope::Home, &ladder, &[], json!([{ "program": "pi", "credential": "own" }])).await;
        spawned(&*launcher(&w, &install, &parts, state, &settings).await, unnamed()).await;

        assert_eq!(shown, Some(json!([{ "program": "claude-code", "credential": "own" }])), "Settings does not show the agents' route");
        assert!(matches!(chose, Answer::Done(_)), "{chose:?}");
        assert_eq!((claude.launches().len(), pi.launches().len()), (1, 1), "each start ran on another program than Home's setting named");
    }

    /// The repository a test chooses for the Builder's worktrees, served by every test's repository.
    const REPOSITORY: &str = "git@example.com:tend/refunds.git";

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
            seat: None,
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

    #[tokio::test]
    async fn the_board_shows_home_first_then_each_garden_a_session_is_in() {
        let (sessions, _program) = spawning().await;
        sessions.publish();
        let empty = sessions.board().borrow().rows.clone();

        let at_home = spawned(&sessions, on("builder", None)).await;
        let in_garden = sessions.spawn_in(GardenId::from_static("billing"), on("builder", None)).await.unwrap().id;
        sessions.publish();
        let shown = sessions.board().borrow().rows.clone();

        let ids = |station: &Value| station["sessions"].as_array().unwrap().iter().map(|row| row["id"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
        assert_eq!(empty[0]["id"], "home");
        assert_eq!((shown[0]["id"].as_str(), ids(&shown[0])), (Some("home"), vec![at_home.to_string()]));
        assert_eq!((shown[1]["id"].as_str(), ids(&shown[1])), (Some("billing"), vec![in_garden]));
    }

    async fn spawned(sessions: &Sessions, input: SessionsSpawnInput) -> SessionId {
        SessionId::parse(sessions.spawn(input).await.unwrap().id).unwrap()
    }

    #[tokio::test]
    async fn a_session_with_no_worktree_or_folder_works_in_a_folder_of_its_own_apart_from_its_launch_folder() {
        let (sessions, program) = spawning().await;

        let (one, two) = (spawned(&sessions, on("builder", None)).await, spawned(&sessions, on("builder", None)).await);

        let launched = program.launches();
        assert_eq!(launched.iter().map(|plan| plan.cwd.clone()).collect::<Vec<_>>(), [one, two].map(|id| PathBuf::from("/tend/work").join(id.as_str())));
        assert!(launched.iter().all(|plan| !plan.folder.starts_with(&plan.cwd) && !plan.cwd.starts_with(&plan.folder)), "{launched:?}");
    }

    #[tokio::test]
    async fn a_session_that_ends_takes_its_own_folder_with_it_and_a_resting_one_keeps_it() {
        let (sessions, _) = spawning().await;
        let (gone, rests) = (spawned(&sessions, on("builder", None)).await, spawned(&sessions, on("builder", None)).await);
        let folder = |id: &SessionId| PathBuf::from("/tend/work").join(id.as_str());
        let there = |id: SessionId| {
            let files = sessions.world.files.clone();
            async move { matches!(files.kind(&folder(&id)).await, Ok(tend_world::FileKind::Folder)) }
        };
        assert!(there(gone.clone()).await && there(rests.clone()).await, "a spawn made no folder of its own");

        sessions.rest(SessionsRestInput { id: rests.to_string() }).await.unwrap();
        assert!(matches!(sessions.end(&person(), &gone, "done".to_owned()).await, Answer::Done(_)));
        for _ in 0..100 {
            if !there(gone.clone()).await {
                break;
            }
            tokio::task::yield_now().await;
        }

        assert!(!there(gone).await, "an ended session's folder stayed");
        assert!(there(rests).await, "a resting session lost its folder");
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
        let (sessions, program, _, _) = spawning_with(Capabilities { tools_list_changed: true, ..Capabilities::default() }).await;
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
    async fn a_rested_session_speaks_for_no_program_and_a_revive_relaunches_it_on_its_conversation_in_its_launch_folder() {
        let (sessions, program) = spawning().await;
        let records = sessions.records.clone();
        tokio::spawn(async move { records.follow().await });
        tokio::task::yield_now().await;
        let id = spawned(&sessions, on("builder", None)).await;
        for _ in 0..100 {
            tokio::task::yield_now().await;
        }
        let first = program.launches()[0].clone();
        let rest = || sessions.rest(SessionsRestInput { id: id.to_string() });
        let revive = |then| sessions.revive(SessionsReviveInput { id: id.to_string(), then, expected_input_revision: None, refresh: None });

        rest().await.unwrap();
        let rested = sessions.speaker(&first.mcp.env[CREDENTIAL]);
        let again = rest().await;
        revive(SessionsReviveInputThen::Words).await.unwrap();
        let live = revive(SessionsReviveInputThen::Words).await;

        let launched = program.launches();
        assert_eq!(rested, None, "a rested session still speaks for its program");
        assert!(matches!(again, Err(Refusal { kind: RefusalKind::Unknown { .. }, .. })), "a resting session rested twice: {again:?}");
        assert_eq!(launched.len(), 2, "the revive launched its program once: {launched:?}");
        assert_eq!(launched[1].folder, sessions.records.get(&SessionRef::from(&id)).unwrap().launch, "relaunched outside its launch folder");
        assert!(matches!(launched[1].resume, Some(Resume::Continue(_))), "the revive started another conversation: {:?}", launched[1].resume);
        assert_eq!(sessions.speaker(&launched[1].mcp.env[CREDENTIAL]), Some(id.clone()));
        assert!(matches!(live, Err(Refusal { kind: RefusalKind::Invalid, .. })), "a running session was revived: {live:?}");
    }

    #[tokio::test]
    async fn a_resting_session_stays_on_the_board_not_alive_and_its_rows_still_read() {
        let (sessions, program) = spawning().await;
        let records = sessions.records.clone();
        tokio::spawn(async move { records.follow().await });
        tokio::task::yield_now().await;
        let id = spawned(&sessions, on("builder", None)).await;
        program.play(vec![Step::Say("Pineapple.".to_owned())]);
        sessions.prompt(said(&id, "remember pineapple")).await.unwrap();
        for _ in 0..100 {
            tokio::task::yield_now().await;
        }

        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();

        let board = sessions.board().borrow().rows.clone();
        let shown = board[0]["sessions"].as_array().unwrap().iter().find(|session| session["id"] == id.as_str()).cloned();
        assert_eq!(shown.as_ref().map(|session| session["alive"].clone()), Some(json!(false)), "the board does not show it resting: {board}");
        let read = sessions.transcript(&SessionsTranscriptInput { id: id.to_string(), read: None, cursor: None, content_id: None, offset: None }).await;
        let rows = serde_json::to_value(read.unwrap()).unwrap()["items"].to_string();
        assert!(rows.contains("remember pineapple") && rows.contains("Pineapple."), "its rows no longer read: {rows}");
    }

    #[tokio::test]
    async fn every_launch_takes_the_mcp_servers_home_declares_beside_tends_own() {
        let (sessions, program, _fake, settings) = spawning_with(Capabilities::default()).await;
        let servers = json!({ "caras": { "url": "https://mcp.caras.app/mcp" }, "notes": { "command": "notes-mcp", "args": ["--stdio"] } });
        let written = settings.write(tend_settings::Scope::Home, &crate::declared::MCP_SERVERS, &[], servers).await;
        assert!(matches!(written, Answer::Done(_)), "{written:?}");

        spawned(&sessions, on("builder", None)).await;

        let launched = program.launches();
        let declared = &launched[0].declared;
        assert_eq!(declared["caras"], tend_programs::Declared::Remote { url: "https://mcp.caras.app/mcp".to_owned() });
        assert_eq!(declared["notes"], tend_programs::Declared::Stdio { command: "notes-mcp".to_owned(), args: vec!["--stdio".to_owned()] });
    }

    #[tokio::test]
    async fn the_board_carries_each_sessions_last_line_running_resting_and_read_back_after_a_restart() {
        let (sessions, program) = following().await;
        let id = spawned(&sessions, on("builder", None)).await;
        let last = || {
            let board = sessions.board().borrow().rows.clone();
            board[0]["sessions"].as_array().unwrap().iter().find(|session| session["id"] == id.as_str()).map(|session| session["lastLine"].clone())
        };
        assert_eq!(last(), Some(Value::Null), "a new agent has said nothing");

        program.play(vec![Step::Say("Looking.\n\n- **Capped** retries at five.".to_owned())]);
        sessions.prompt(said(&id, "cap the retries")).await.unwrap();
        settled_words(&program).await;
        assert_eq!(last(), Some(json!("Capped retries at five.")), "a running agent");

        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();
        assert_eq!(last(), Some(json!("Capped retries at five.")), "a resting agent");

        lock(&sessions.rested).clear();
        sessions.publish();
        settled_words(&program).await;
        assert_eq!(last(), Some(json!("Capped retries at five.")), "a resting agent whose rows this daemon had not read");
    }

    #[tokio::test]
    async fn the_persons_words_to_a_resting_session_revive_it_once_on_its_conversation_and_reach_it_once_in_order() {
        let (sessions, program) = spawning().await;
        let records = sessions.records.clone();
        tokio::spawn(async move { records.follow().await });
        tokio::task::yield_now().await;
        let id = spawned(&sessions, on("builder", None)).await;
        for _ in 0..100 {
            tokio::task::yield_now().await;
        }
        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();
        let say = |words: &str| sessions.prompt(said(&id, words));

        let (first, second) = futures::join!(say("which word did I ask you to remember?"), say("one word, please"));
        for _ in 0..100 {
            tokio::task::yield_now().await;
        }

        assert!(first.is_ok() && second.is_ok(), "words to a resting session were refused: {first:?} {second:?}");
        let launched = program.launches();
        assert_eq!(launched.len(), 2, "the words revived it other than once: {launched:?}");
        assert!(matches!(launched[1].resume, Some(Resume::Continue(_))), "the words started another conversation: {:?}", launched[1].resume);
        let said: Vec<String> = program.deliveries().into_iter().map(|delivery| delivery.text).collect();
        let at = |words: &str| said.iter().enumerate().filter(|(_, text)| text.contains(words)).map(|(n, _)| n).collect::<Vec<_>>();
        let (asked, pressed) = (at("which word did I ask you to remember?"), at("one word, please"));
        assert!(asked.len() == 1 && pressed.len() == 1 && asked[0] < pressed[0], "the words did not reach it once each, in order: {said:?}");
        assert_eq!(sessions.speaker(&launched[1].mcp.env[CREDENTIAL]), Some(id.clone()), "the revived session does not speak for its program");
    }

    // traces: D5 keep "Putting a conversation to rest hands back every word it still held"
    #[tokio::test]
    async fn words_a_session_held_when_it_was_rested_reach_it_once_in_order_when_words_wake_it() {
        let (sessions, program) = spawning().await;
        let records = sessions.records.clone();
        tokio::spawn(async move { records.follow().await });
        tokio::task::yield_now().await;
        let id = spawned(&sessions, on("builder", None)).await;
        let turns = sessions.turns(id.as_str()).unwrap();
        turns.stop(Hand::Person).await;
        let held = turns.deliver(Delivery { words: "Tend says carry on".to_owned(), from: Hand::Tend, when: When::Queue, files: Vec::new() }).await;
        assert!(matches!(held, Delivered::Held(_)), "{held:?}");
        drop(turns);

        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();
        sessions.prompt(said(&id, "are you there?")).await.unwrap();
        for _ in 0..100 {
            tokio::task::yield_now().await;
        }

        let said: Vec<String> = program.deliveries().into_iter().map(|delivery| delivery.text).collect();
        let at = |words: &str| said.iter().enumerate().filter(|(_, text)| text.contains(words)).map(|(n, _)| n).collect::<Vec<_>>();
        let (station, person) = (at("Tend says carry on"), at("are you there?"));
        assert!(
            station.len() == 1 && person.len() == 1 && station[0] < person[0],
            "the held words did not reach it once, before the words that woke it: {said:?}"
        );
    }

    #[tokio::test]
    async fn a_spawn_whose_scarf_names_a_repository_works_in_a_worktree_of_its_own_and_a_revive_comes_back_there_with_its_skills() {
        let (sessions, program, _, settings) = spawning_with(Capabilities::default()).await;
        let records = sessions.records.clone();
        tokio::spawn(async move { records.follow().await });
        tokio::task::yield_now().await;
        let chosen = settings.write(tend_settings::Scope::Home, &SettingId::from_static("builder.repository"), &[], json!(REPOSITORY)).await;
        let id = spawned(&sessions, with_skill("tend-notes", "Keep notes as you go.")).await;
        for _ in 0..100 {
            tokio::task::yield_now().await;
        }

        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();
        sessions
            .revive(SessionsReviveInput { id: id.to_string(), then: SessionsReviveInputThen::Words, expected_input_revision: None, refresh: None })
            .await
            .unwrap();

        assert!(matches!(chosen, Answer::Done(_)), "{chosen:?}");
        let holdings = sessions.records.get(&SessionRef::from(&id)).unwrap().holdings;
        let [Holding::Worktree(wt)] = holdings.as_slice() else { panic!("the session holds no worktree of its own: {holdings:?}") };
        let launched = program.launches();
        assert_eq!((wt.remote.as_str(), &launched[0].cwd), (REPOSITORY, &wt.path), "the spawn works outside a worktree of the repository");
        assert_eq!((&launched[1].cwd, &launched[1].skills), (&launched[0].cwd, &launched[0].skills), "the revive came back elsewhere or with other skills");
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

        let code_only = sessions.start(&caller, caller.starts_in(), ScarfId::from_static(tracer::GATE), Brief::new("Judge."), None).await;
        let nowhere = sessions.start(&caller, caller.starts_in(), ScarfId::from_static("nowhere"), Brief::new("Wander."), None).await;

        for started in [&code_only, &nowhere] {
            assert!(matches!(started, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{started:?}");
        }
        assert_eq!(program.launches().len(), 1, "a refused start launched its program");
    }

    // traces: D20 keep "A worker's garden ends with the worker, and its helpers' gardens with it"
    #[tokio::test]
    async fn a_helper_ended_with_its_planter_stops_its_program_here_too() {
        let (sessions, _program) = spawning().await;
        let planter = spawned(&sessions, on("builder", None)).await;
        let caller = Caller { who: Hand::Session(planter.clone()), ..person() };
        let Answer::Done(done) = sessions.start(&caller, caller.starts_in(), ScarfId::from_static("tracer"), Brief::new("Help."), None).await else {
            panic!("the helper did not start")
        };
        let helper = SessionId::parse(done.fields().get("started").and_then(Value::as_str).unwrap()).unwrap();
        assert!(sessions.alive(&helper), "the helper's program never ran here");

        assert!(matches!(sessions.end(&person(), &planter, "done".to_owned()).await, Answer::Done(_)));
        for _ in 0..50 {
            if !sessions.alive(&helper) {
                break;
            }
            tokio::task::yield_now().await;
        }

        assert!(sessions.records.ended(&SessionRef::from(&helper)), "the helper outlived its planter");
        assert!(!sessions.alive(&helper), "an ended helper's program still runs here");
    }

    #[tokio::test]
    async fn a_start_runs_as_its_starters_child_and_d11_keeps_its_brief() {
        let (sessions, program) = spawning().await;
        let parent = spawned(&sessions, on("builder", None)).await;
        let caller = Caller { who: Hand::Session(parent.clone()), ..person() };

        let started = sessions.start(&caller, caller.starts_in(), ScarfId::from_static("tracer"), Brief::new("Read the notes."), None).await;

        let Answer::Done(done) = started else { panic!("the start was refused: {started:?}") };
        let child = SessionId::parse(done.fields().get("started").and_then(Value::as_str).unwrap()).unwrap();
        assert_eq!(sessions.records.find(&SessionRef::from(&child)).unwrap().parent, Some(parent), "the child is not in its starter's tree");
        assert_eq!(sessions.records.brief(&child), Ok(Some(Brief::new("Read the notes."))));
        assert_eq!(program.launches().len(), 2, "the start launched no program");
        assert!(sessions.caller(&child).is_some(), "the started session does not call tools");
    }

    #[tokio::test]
    async fn a_start_made_again_under_its_key_answers_the_first_session_and_launches_nothing_more() {
        let (sessions, program) = spawning().await;
        let parent = spawned(&sessions, on("builder", None)).await;
        let caller = Caller { who: Hand::Session(parent), ..person() };
        let start = || sessions.start(&caller, caller.starts_in(), ScarfId::from_static("tracer"), Brief::new("Read the notes."), Some("notes".to_owned()));

        let (first, again) = (start().await, start().await);

        let Answer::Done(done) = &first else { panic!("the start was refused: {first:?}") };
        assert_eq!(
            Some(done),
            match &again {
                Answer::Done(done) => Some(done),
                _ => None,
            },
            "the second start answered {again:?}"
        );
        assert_eq!(program.launches().len(), 2, "a start made again under its key launched another program");
    }

    /// A session whose next turn holds at its first command, on a program gated by the helper, with
    /// D11 following its turns.
    async fn holding() -> (Arc<Sessions>, SessionId, FakeWorld) {
        let (sessions, program, fake, _) = spawning_with(Capabilities { blocking_hook: true, ..Capabilities::default() }).await;
        let records = sessions.records.clone();
        tokio::spawn(async move { records.follow().await });
        tokio::task::yield_now().await;
        let id = spawned(&sessions, on("builder", None)).await;
        fake.processes.script("/helper", Script::Runs);
        program.play(vec![Step::Run("make test".to_owned())]);
        (sessions, id, fake)
    }

    fn until(id: &SessionId, until: SessionsAwaitInputSessionUntil, timeout_ms: Option<u64>) -> SessionsAwaitInput {
        SessionsAwaitInput { message: None, session: Some(SessionsAwaitInputSession { id: id.to_string(), until }), timeout_ms: timeout_ms.map(Into::into) }
    }

    /// What the program has been told, once every task settles.
    async fn settled_words(program: &FakeProgram) -> Vec<String> {
        for _ in 0..200 {
            tokio::task::yield_now().await;
        }
        program.deliveries().into_iter().map(|delivery| delivery.text).collect()
    }

    async fn following() -> (Arc<Sessions>, Arc<FakeProgram>) {
        let (sessions, program) = spawning().await;
        let records = sessions.records.clone();
        tokio::spawn(async move { records.follow().await });
        tokio::task::yield_now().await;
        (sessions, program)
    }

    fn change(id: &SessionId, scarf: &str) -> SessionsMoveInput {
        SessionsMoveInput { id: id.to_string(), station_id: scarf.to_owned() }
    }

    fn revive(id: &SessionId, then: SessionsReviveInputThen) -> SessionsReviveInput {
        SessionsReviveInput { id: id.to_string(), then, expected_input_revision: None, refresh: None }
    }

    // traces: D5 keep "A notice never starts a turn and never steers"
    #[tokio::test]
    async fn a_scarf_changed_on_an_idle_agent_starts_no_turn_moves_the_board_and_the_next_wake_says_where_it_stands() {
        let (sessions, program) = following().await;
        let id = spawned(&sessions, on("builder", None)).await;
        let before = sessions.board().borrow().revision;

        sessions.move_to(change(&id, "tracer")).await.unwrap();
        sessions.move_to(change(&id, "builder")).await.unwrap();

        assert!(settled_words(&program).await.is_empty(), "a scarf press woke a resting agent");
        assert!(sessions.board().borrow().revision > before, "the board did not move, so the helper never looks at the new tool list");

        sessions.prompt(said(&id, "what can you do?")).await.unwrap();
        let told = settled_words(&program).await;
        assert_eq!(told.len(), 1, "the notice took a turn of its own: {told:?}");
        assert!(told[0].starts_with("The person changed your scarf: you wear the builder scarf now"), "{told:?}");
        assert!(!told[0].contains("tracer"), "it replayed a change: {told:?}");
        assert!(told[0].ends_with("what can you do?"), "{told:?}");
    }

    // traces: D5 keep "A notice never starts a turn and never steers"
    #[tokio::test]
    async fn a_scarf_changed_on_a_working_agent_spends_no_turn_moves_the_board_now_and_the_next_real_turn_hears_it() {
        let (sessions, program) = following().await;
        let id = spawned(&sessions, on("builder", None)).await;
        program.play(vec![Step::Agent("scout".to_owned())]);
        sessions.prompt(said(&id, "go")).await.unwrap();
        assert_eq!(settled_words(&program).await.len(), 1);
        assert!(lock(&sessions.live).get(&id).is_some_and(|live| live.working), "the agent never worked");
        let before = sessions.board().borrow().revision;

        sessions.move_to(change(&id, "tracer")).await.unwrap();
        sessions.move_to(change(&id, "builder")).await.unwrap();

        assert!(sessions.board().borrow().revision > before, "the board waited for the turn, so the tools are wrong until the agent hears");
        assert_eq!(settled_words(&program).await, ["go"], "the notice steered in");
        program.report("scout");
        assert_eq!(settled_words(&program).await, ["go"], "the notice spent a turn");
        assert!(!lock(&sessions.live).get(&id).is_some_and(|live| live.working), "a held notice keeps it working");

        sessions.prompt(said(&id, "what can you do?")).await.unwrap();
        let told = settled_words(&program).await;
        assert_eq!(told.len(), 2, "{told:?}");
        assert!(told[1].starts_with("The person changed your scarf: you wear the builder scarf now"), "{told:?}");
        assert!(!told[1].contains("tracer"), "it replayed a change: {told:?}");
        assert!(told[1].ends_with("what can you do?"), "{told:?}");
    }

    // traces: D5 keep "A notice never starts a turn and never steers"
    #[tokio::test]
    async fn a_scarf_changed_on_an_agent_with_no_program_launches_nothing_and_the_words_that_wake_it_carry_it() {
        let (sessions, program) = following().await;
        let id = spawned(&sessions, on("builder", None)).await;
        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();

        sessions.move_to(change(&id, "tracer")).await.unwrap();
        assert_eq!(program.launches().len(), 1, "a scarf press launched a resting agent");
        assert!(settled_words(&program).await.is_empty());

        sessions.prompt(said(&id, "are you there?")).await.unwrap();
        let told = settled_words(&program).await;
        assert_eq!(told.len(), 1, "{told:?}");
        assert!(told[0].starts_with("The person changed your scarf: you wear the tracer scarf now"), "{told:?}");
    }

    #[tokio::test]
    async fn reviving_or_restarting_an_agent_no_turn_ran_on_tells_it_nothing_and_a_restart_of_a_working_one_carries_on() {
        let (sessions, program) = following().await;
        let id = spawned(&sessions, on("builder", None)).await;

        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();
        sessions.revive(revive(&id, SessionsReviveInputThen::Words)).await.unwrap();
        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();
        sessions.revive(revive(&id, SessionsReviveInputThen::Continue)).await.unwrap();
        assert_eq!(program.launches().len(), 3, "each press launches it again");
        assert!(settled_words(&program).await.is_empty(), "a press on a resting agent spent a turn");

        program.play(vec![Step::Agent("helper".to_owned())]);
        sessions.prompt(said(&id, "go")).await.unwrap();
        settled_words(&program).await;
        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();
        sessions.revive(revive(&id, SessionsReviveInputThen::Continue)).await.unwrap();
        let told = settled_words(&program).await;
        assert_eq!(told.last().map(String::as_str), Some(CONTINUE), "a restart that cut a turn off does not carry on: {told:?}");
    }

    #[tokio::test]
    async fn a_revive_sends_the_words_a_session_held_and_adds_none() {
        let (sessions, program) = following().await;
        let id = spawned(&sessions, on("builder", None)).await;
        let turns = sessions.turns(id.as_str()).unwrap();
        turns.stop(Hand::Person).await;
        turns.deliver(Delivery { words: "Tend says carry on".to_owned(), from: Hand::Tend, when: When::Queue, files: Vec::new() }).await;
        drop(turns);
        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();

        sessions.revive(revive(&id, SessionsReviveInputThen::Words)).await.unwrap();

        assert_eq!(settled_words(&program).await, ["Tend says carry on"]);
    }

    // traces: D11 keep "A session's heading is always its callsign"
    #[tokio::test]
    async fn the_board_heads_an_agent_with_its_callsign_and_keeps_its_first_name_beside_it_through_a_rest_and_a_revive() {
        let (sessions, _program) = following().await;
        let mut input = on("builder", None);
        input.display_name = "paint the fence".to_owned();
        let id = spawned(&sessions, input).await;
        let callsign = sessions.records.get(&SessionRef::from(&id)).unwrap().callsign;
        let shown = || {
            let board = sessions.board().borrow().rows.clone();
            let found = board[0]["sessions"].as_array().unwrap().iter().find(|session| session["id"] == id.as_str()).cloned().unwrap();
            (found["callsign"].as_str().unwrap().to_owned(), found["displayName"].as_str().unwrap().to_owned())
        };

        assert_eq!(shown(), (callsign.clone(), "paint the fence".to_owned()), "a new agent");
        sessions.rest(SessionsRestInput { id: id.to_string() }).await.unwrap();
        assert_eq!(shown(), (callsign.clone(), "paint the fence".to_owned()), "a resting agent");
        sessions.revive(revive(&id, SessionsReviveInputThen::Words)).await.unwrap();
        assert_eq!(shown(), (callsign, "paint the fence".to_owned()), "a revived agent");
        assert_eq!(sessions.records.get(&SessionRef::from(&id)).unwrap().identity_revision, 0, "a start's name is no rename");
    }

    fn said(id: &SessionId, words: &str) -> SessionsPromptInput {
        SessionsPromptInput {
            id: id.to_string(),
            message: words.to_owned(),
            attachments: None,
            delivery: SessionsPromptInputDelivery::Queue,
            recall: None,
            request_id: None,
            expected_input_revision: None,
        }
    }

    #[tokio::test]
    async fn a_session_is_awaited_running_while_its_turn_runs_and_resting_once_the_persons_stop_ends_it() {
        let (sessions, id, _fake) = holding().await;

        sessions.prompt(said(&id, "run the tests")).await.unwrap();
        let running = sessions.awaited(until(&id, SessionsAwaitInputSessionUntil::Running, None)).await;
        sessions.abort(SessionsAbortInput { id: id.to_string() }).await.unwrap();
        let resting = sessions.awaited(until(&id, SessionsAwaitInputSessionUntil::Resting, None)).await;

        assert_eq!(running, Ok(SessionAwaitAnswer::Session { state: SessionAwaitState::Running }));
        assert_eq!(resting, Ok(SessionAwaitAnswer::Session { state: SessionAwaitState::Resting }));
    }

    #[tokio::test]
    async fn an_await_that_outlasts_its_timeout_answers_timeout_and_one_for_no_session_is_refused() {
        let (sessions, id, fake) = holding().await;

        let waited = sessions.awaited(until(&id, SessionsAwaitInputSessionUntil::Running, Some(1_000)));
        let (timed_out, ()) = tokio::join!(waited, async {
            tokio::task::yield_now().await;
            fake.clock.advance(std::time::Duration::from_secs(1));
        });
        let nobody = sessions.awaited(until(&SessionId::from_static("s-nobody"), SessionsAwaitInputSessionUntil::Running, None)).await;

        assert_eq!(timed_out, Ok(SessionAwaitAnswer::Timeout {}));
        assert!(matches!(nobody, Err(Refusal { kind: RefusalKind::Unknown { .. }, .. })), "{nobody:?}");
    }

    /// The machine's memory reads `available_gib` free of 16 GiB, as Linux's `/proc/meminfo` says.
    async fn memory_free(w: &World, available_gib: u64) {
        let meminfo = format!("MemTotal: {} kB\nMemAvailable: {} kB\n", 16 << 20, available_gib << 20);
        w.files.create_dir_all(Path::new("/proc")).await.unwrap();
        w.files.write_atomic(Path::new("/proc/meminfo"), meminfo.into()).await.unwrap();
    }

    // traces: D16 test "A spawn short of memory answers at once"
    #[tokio::test]
    async fn a_spawn_short_of_memory_answers_at_once_shows_it_waits_and_launches_once_memory_frees() {
        let (sessions, program, fake, _) = spawning_with(Capabilities::default()).await;
        memory_free(&fake.world, 4).await;

        let id = spawned(&sessions, on("builder", None)).await;
        let row = sessions.board().borrow().rows[0]["sessions"][0]["conversation"]["waitingForMemory"].clone();
        assert!(sessions.waits_for_memory(&id), "its launch waits for memory");
        assert!(row["since"].is_string(), "the board row says since when it waits: {row}");
        assert!(program.launches().is_empty(), "nothing launched past the floor");

        memory_free(&fake.world, 8).await;
        fake.clock.advance(tend_machines::WAITING_RECHECK);
        for _ in 0..50 {
            tokio::task::yield_now().await;
        }
        assert_eq!(program.launches().len(), 1, "it launched once memory freed");
        assert!(!sessions.waits_for_memory(&id));
        assert_eq!(sessions.board().borrow().rows[0]["sessions"][0]["conversation"]["waitingForMemory"], Value::Null);
    }

    #[tokio::test]
    async fn a_session_that_ends_while_its_new_launch_waits_for_memory_does_not_launch() {
        let (sessions, program, fake, _) = spawning_with(Capabilities::default()).await;
        let id = spawned(&sessions, on("builder", None)).await;
        program.play(vec![Step::Agent("helper".to_owned())]);
        sessions.prompt(said(&id, "go")).await.unwrap();
        for _ in 0..200 {
            tokio::task::yield_now().await;
        }
        sessions.move_to(SessionsMoveInput { id: id.to_string(), station_id: "scout".to_owned() }).await.unwrap();
        memory_free(&fake.world, 4).await;

        program.report("helper");
        for _ in 0..200 {
            tokio::task::yield_now().await;
        }
        assert!(sessions.waits_for_memory(&id), "its launch does not wait for memory");
        sessions.delete(SessionsAbortInput { id: id.to_string() }).await.unwrap();
        memory_free(&fake.world, 8).await;
        fake.clock.advance(tend_machines::WAITING_RECHECK);
        for _ in 0..200 {
            tokio::task::yield_now().await;
        }

        assert_eq!(program.launches().len(), 1, "an ended session launched again");
        assert!(!sessions.alive(&id), "an ended session runs");
    }
}
