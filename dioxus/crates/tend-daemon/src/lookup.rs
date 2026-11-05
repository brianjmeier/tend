//! The roster D26 reads: D11's sessions here, joined with the sessions each linked machine hosts,
//! each with `host` that machine. Home reads a machine's sessions again whenever its board moves,
//! and runs the person's session verbs on the machine that hosts the session. What each machine last
//! listed and drew, and when, is kept on the state document, so a machine away when this daemon starts
//! still shows, and is forgotten only once it is unlinked.

use std::collections::BTreeMap;
use std::future::Future;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::StreamExt;
use futures::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tend_link::{Link, Links, Request, Revision};
use tend_sdk::{Hand, Roster, RosterEntry, SessionLookup, SessionRef};
use tend_state::{Key, Writer};
use tend_wire::Procedure;
use tend_wire::r#gen::{logs, sessions as wire};
use tend_wire::next::{
    self as next, Answer, Garden, GardenId, LinkState, MachineFault, MachineReason, Refusal, RefusalKind, RoleName, ScarfId, SessionId, WorkState,
};
use tend_world::{At, MachineId, World};
use tokio::sync::watch;

use crate::sessions::lock;

/// The procedure a linked machine runs to list the sessions it hosts.
/// shortcut: R2 names it and mirrors `RosterEntry` as `Listed`, and only D26 and the person's
/// transcript, prompt and recall read the joined roster, until D11's `host_of` and listing know
/// the linked machines and every reader gets them.
pub(crate) const ROSTER: &str = "sessions.roster";

/// The procedure a machine runs for a hand-off to a role in a garden that lives on it.
pub(crate) const HAND_OFF: &str = "gardens.handOff";

/// A hand-off crossing machines.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct HandedOff {
    pub(crate) garden: GardenId,
    pub(crate) to: RoleName,
    pub(crate) title: String,
    pub(crate) brief: String,
}

/// How long a machine whose sessions could not be read waits before it is read again.
pub(crate) const READ_AGAIN: Duration = Duration::from_secs(5);

/// A session as its host lists it for another machine, which names the host itself.
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Listed {
    id: SessionId,
    callsign: String,
    scarf: ScarfId,
    garden: GardenId,
    worktree: Option<PathBuf>,
    state: WorkState,
    parent: Option<SessionId>,
}

/// The sessions `roster` lists, as another machine reads them.
pub(crate) fn listed(roster: &Roster) -> Result<Value, String> {
    let listed: Vec<Listed> = roster
        .entries
        .iter()
        .map(|entry| Listed {
            id: entry.id.clone(),
            callsign: entry.callsign.clone(),
            scarf: entry.scarf.clone(),
            garden: entry.garden.clone(),
            worktree: entry.worktree.clone(),
            state: entry.state.clone(),
            parent: entry.parent.clone(),
        })
        .collect();
    serde_json::to_value(listed).map_err(|error| format!("{ROSTER} answered what it cannot write: {error}"))
}

/// A linked machine's board row and the garden its session is in.
pub(crate) type FarRow = (tend_wire::next::GardenId, Value);

/// The rows `board`, a machine's board, draws for the sessions it `listed`, each naming `machine`:
/// never a row it shows for a machine it links to in turn.
fn rows_of(machine: &MachineId, board: &Value, listed: &[RosterEntry]) -> Vec<FarRow> {
    let rows = board.as_array().into_iter().flatten().filter_map(|station| station.get("sessions")?.as_array()).flatten();
    let entry_of = |row: &Value| listed.iter().find(|entry| row.get("id").and_then(Value::as_str) == Some(entry.id.as_str()));
    rows.filter_map(|row| {
        let entry = entry_of(row)?;
        let mut row = row.clone();
        row["machine"] = Value::String(machine.to_string());
        Some((entry.garden.clone(), row))
    })
    .collect()
}

/// What a machine last answered, kept across this daemon's restarts.
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct LastRead {
    listed: Vec<Listed>,
    rows: Vec<FarRow>,
    seen: At,
}

const LAST_READ: &str = "machines/last-read";
const LAST_GARDENS: &str = "machines/last-gardens";

fn last_read_key(machine: &MachineId) -> Option<Key> {
    Key::parse(&format!("{LAST_READ}/{machine}")).ok()
}

/// The machine a key in one of the kept folders is about.
fn machine_of(key: &Key) -> Option<MachineId> {
    key.as_str().rsplit('/').next().and_then(|name| MachineId::parse(name).ok())
}

fn entry_on(machine: &MachineId, Listed { id, callsign, scarf, garden, worktree, state, parent }: Listed) -> RosterEntry {
    RosterEntry { id, callsign, scarf, garden, host: machine.clone(), worktree, state, parent }
}

pub(crate) struct Joined {
    w: World,
    state: Arc<Writer>,
    here: Arc<tend_sessions::Sessions>,
    links: Links,
    /// The sessions each linked machine hosted when last read.
    far: Mutex<BTreeMap<MachineId, Roster>>,
    /// The board rows each linked machine drew for those sessions when last read.
    shown: Mutex<BTreeMap<MachineId, Vec<FarRow>>>,
    /// When each linked machine last answered.
    seen: Mutex<BTreeMap<MachineId, At>>,
    /// The gardens that live on each linked machine, as it last listed them; its standing ones are
    /// its own and not among them.
    gardens: Mutex<BTreeMap<MachineId, Vec<Garden>>>,
    /// The sessions a linked machine listed once and lists no longer: ended there.
    /// shortcut: kept until the daemon stops, until D11 answers `ended` for a linked machine's sessions.
    ended: Mutex<Roster>,
    board: watch::Sender<Vec<FarRow>>,
    joined: watch::Sender<Arc<Roster>>,
}

impl Joined {
    /// What each machine last answered, as `state` keeps it, joined with the sessions `here`.
    pub(crate) fn new(w: World, state: Arc<Writer>, here: Arc<tend_sessions::Sessions>, links: Links) -> Joined {
        let (mut far, mut shown, mut seen) = (BTreeMap::new(), BTreeMap::new(), BTreeMap::new());
        let doc = state.watch().borrow().clone();
        for key in doc.keys(LAST_READ) {
            let Some(machine) = machine_of(key) else { continue };
            let Ok(Some(last)) = doc.get::<LastRead>(key) else {
                tracing::warn!(%machine, "what a machine last answered does not read; it shows again once it answers");
                continue;
            };
            let entries = last.listed.iter().cloned().map(|listed| entry_on(&machine, listed)).collect();
            far.insert(machine.clone(), Roster { entries });
            shown.insert(machine.clone(), last.rows.clone());
            seen.insert(machine, last.seen);
        }
        let mut gardens = BTreeMap::new();
        for key in doc.keys(LAST_GARDENS) {
            if let (Some(machine), Ok(Some(kept))) = (machine_of(key), doc.get::<Vec<Garden>>(key)) {
                gardens.insert(machine, (*kept).clone());
            }
        }
        let rows: Vec<FarRow> = shown.values().flatten().cloned().collect();
        let joined = watch::Sender::new(here.watch().borrow().clone());
        Joined {
            w,
            state,
            here,
            links,
            far: Mutex::new(far),
            shown: Mutex::new(shown),
            seen: Mutex::new(seen),
            gardens: Mutex::new(gardens),
            ended: Mutex::default(),
            board: watch::Sender::new(rows),
            joined,
        }
    }

    /// The sessions this machine hosts now.
    pub(crate) fn local(&self) -> Arc<Roster> {
        self.here.watch().borrow().clone()
    }

    /// Every garden that lives on a linked machine, each naming it.
    pub(crate) fn far_gardens(&self) -> Vec<Garden> {
        let held = lock(&self.gardens);
        held.iter().flat_map(|(machine, gardens)| gardens.iter().cloned().map(move |garden| Garden { machine: machine.to_string(), ..garden })).collect()
    }

    /// The machine `g` lives on and the link to it, when it lives on a linked machine.
    ///
    /// # Errors
    /// `Invalid`, naming them, when more than one linked machine lists `g`.
    pub(crate) fn garden_host(&self, g: &GardenId) -> Result<Option<(MachineId, Arc<Link>)>, Refusal> {
        let claims: Vec<MachineId> =
            lock(&self.gardens).iter().filter(|(_, gardens)| gardens.iter().any(|garden| garden.id == *g)).map(|(machine, _)| machine.clone()).collect();
        let [machine] = claims.as_slice() else {
            if claims.is_empty() {
                return Ok(None);
            }
            let machines = claims.iter().map(MachineId::as_str).collect::<Vec<_>>().join(" and ");
            return Err(Refusal { kind: RefusalKind::Invalid, why: format!("{g} is listed by each of {machines}") });
        };
        Ok(self.links.borrow().get(machine).cloned().map(|link| (machine.clone(), link)))
    }

    /// Reads the gardens that live on `machine`, keeping them; a machine that cannot answer keeps those
    /// it listed last.
    pub(crate) async fn read_gardens(&self, machine: &MachineId, link: &Link) {
        let read = link.request(&Hand::Tend, Request { procedure: next::GardensList::NAME.to_owned(), input: serde_json::json!({}) }).await;
        let listed = match read.map(serde_json::from_value::<Vec<Garden>>) {
            Ok(Ok(listed)) => listed,
            Ok(Err(error)) => return tracing::warn!(%machine, %error, "a machine listed its gardens in words this one cannot read"),
            Err(fault) => return tracing::warn!(%machine, %fault, "a machine's gardens could not be read"),
        };
        let lives: Vec<Garden> = listed.into_iter().filter(|garden| garden.id != next::HOME && garden.id != next::ERRANDS).collect();
        lock(&self.gardens).insert(machine.clone(), lives.clone());
        let Ok(key) = Key::parse(&format!("{LAST_GARDENS}/{machine}")) else { return };
        if !matches!(self.state.try_commit(|doc| doc.put(key, lives)).await, Ok(Ok(()))) {
            tracing::warn!(%machine, "the gardens a machine last listed were not kept");
        }
    }

    /// When `machine` last answered; none before it ever has.
    pub(crate) fn seen(&self, machine: &MachineId) -> Option<At> {
        lock(&self.seen).get(machine).copied()
    }

    /// Keeps what `machine` answered: a daemon that restarts while it is away still shows it.
    async fn keep(&self, machine: &MachineId, last: LastRead) {
        let Some(key) = last_read_key(machine) else { return };
        let kept = self.state.try_commit(|doc| doc.put(key, last)).await;
        if !matches!(kept, Ok(Ok(()))) {
            tracing::warn!(%machine, "what a machine last answered was not kept");
        }
    }

    /// Forgets what the machines no longer linked last answered.
    async fn forget_unlinked(&self, now: &BTreeMap<MachineId, Arc<Link>>) {
        lock(&self.far).retain(|machine, _| now.contains_key(machine));
        lock(&self.shown).retain(|machine, _| now.contains_key(machine));
        lock(&self.seen).retain(|machine, _| now.contains_key(machine));
        lock(&self.gardens).retain(|machine, _| now.contains_key(machine));
        let doc = self.state.watch().borrow().clone();
        let kept = doc.keys(LAST_READ).chain(doc.keys(LAST_GARDENS));
        let gone: Vec<Key> = kept.filter(|key| !machine_of(key).is_some_and(|machine| now.contains_key(&machine))).cloned().collect();
        if gone.is_empty() {
            return;
        }
        let forgotten = self
            .state
            .try_commit(|doc| {
                gone.iter().for_each(|key| {
                    doc.remove(key);
                });
                Ok::<(), std::convert::Infallible>(())
            })
            .await;
        if forgotten.is_err() {
            tracing::warn!("what an unlinked machine last answered was not forgotten");
        }
    }

    /// Keeps the joined roster for as long as the daemon runs: on each change here, and on each move
    /// of a linked machine's board, read again from that machine.
    pub(crate) async fn follow(&self) {
        futures::join!(self.follow_here(), self.follow_far());
    }

    async fn follow_here(&self) {
        let mut here = self.here.watch();
        while here.changed().await.is_ok() {
            self.publish();
        }
    }

    async fn follow_far(&self) {
        let mut links = self.links.clone();
        loop {
            let now = links.borrow_and_update().clone();
            self.forget_unlinked(&now).await;
            self.publish();
            let followed = join_all(now.iter().map(|(machine, link)| self.follow_one(machine, link)));
            let changed = links.changed();
            tokio::pin!(changed);
            tokio::select! {
                _ = followed => {
                    // No machine left to follow, or every board ended: only a change of links ends this.
                    if (&mut changed).await.is_err() {
                        return;
                    }
                }
                changed = &mut changed => if changed.is_err() {
                    return;
                },
            }
        }
    }

    /// Reads `machine`'s sessions on each move of its board; a read that failed is tried again every
    /// `READ_AGAIN` until it answers or the board moves again.
    async fn follow_one(&self, machine: &MachineId, link: &Link) {
        let mut frames = link.stream(Revision(0));
        while let Some(frame) = frames.next().await {
            let mut body = frame.body;
            while !self.read(machine, link, &body).await {
                tokio::select! {
                    frame = frames.next() => match frame {
                        Some(frame) => body = frame.body,
                        None => return,
                    },
                    () = self.w.timers.sleep_until(self.w.clock.now() + READ_AGAIN) => {}
                }
            }
        }
    }

    /// Reads `machine`'s sessions, saying whether it answered; a machine that cannot answer keeps those
    /// it listed last, so mail to them is refused naming the machine, never as no such session.
    async fn read(&self, machine: &MachineId, link: &Link, board: &Value) -> bool {
        let read = link.request(&Hand::Tend, Request { procedure: ROSTER.to_owned(), input: Value::Null }).await;
        let listed = match read.map(serde_json::from_value::<Vec<Listed>>) {
            Ok(Ok(listed)) => listed,
            Ok(Err(error)) => {
                tracing::warn!(%machine, %error, "a machine listed its sessions in words this one cannot read");
                return false;
            }
            Err(fault) => {
                tracing::warn!(%machine, %fault, "a machine's sessions could not be read");
                return false;
            }
        };
        let entries: Vec<RosterEntry> = listed.iter().cloned().map(|listed| entry_on(machine, listed)).collect();
        let rows = rows_of(machine, board, &entries);
        let seen = self.w.clock.wall();
        lock(&self.seen).insert(machine.clone(), seen);
        lock(&self.shown).insert(machine.clone(), rows.clone());
        let before = lock(&self.far).insert(machine.clone(), Roster { entries: entries.clone() }).map(|roster| roster.entries).unwrap_or_default();
        lock(&self.ended).entries.extend(before.into_iter().filter(|was| !entries.iter().any(|is| is.id == was.id)));
        self.publish();
        self.keep(machine, LastRead { listed, rows, seen }).await;
        self.read_gardens(machine, link).await;
        true
    }

    /// The board rows every linked machine drew for its sessions, each naming that machine.
    pub(crate) fn board(&self) -> watch::Receiver<Vec<FarRow>> {
        self.board.subscribe()
    }

    fn publish(&self) {
        let rows: Vec<FarRow> = lock(&self.shown).values().flatten().cloned().collect();
        self.board.send_if_modified(|shown| {
            let changed = *shown != rows;
            if changed {
                *shown = rows;
            }
            changed
        });
        let mut entries = self.here.watch().borrow().entries.clone();
        entries.extend(lock(&self.far).values().flat_map(|roster| roster.entries.iter().cloned()));
        self.joined.send_if_modified(|joined| {
            let changed = joined.entries != entries;
            if changed {
                *joined = Arc::new(Roster { entries });
            }
            changed
        });
    }

    /// The link to the machine that hosts `id`, when a linked machine does and this one does not.
    fn host(&self, id: &str) -> Option<Arc<Link>> {
        let r = SessionRef::new(id);
        let host = self.find(&r)?.host;
        self.links.borrow().get(&host).cloned()
    }

    /// Whether `r` names a session a linked machine hosted and has ended.
    fn ended_there(&self, r: &SessionRef) -> bool {
        self.here.find(r).is_none() && self.far(r).is_none() && lock(&self.ended).find(r).is_some()
    }

    fn far(&self, r: &SessionRef) -> Option<RosterEntry> {
        lock(&self.far).values().find_map(|roster| roster.find(r).cloned())
    }

    /// Every machine that claims `r`, this one first. A session's own id here is this machine's alone,
    /// whatever a far machine lists.
    fn claimants(&self, r: &SessionRef) -> Vec<MachineId> {
        let here = self.here.find(r);
        if let Some(entry) = here.as_ref().filter(|entry| entry.id.as_str() == r.as_str()) {
            return vec![entry.host.clone()];
        }
        let far: Vec<MachineId> = lock(&self.far).iter().filter(|(_, roster)| roster.find(r).is_some()).map(|(machine, _)| machine.clone()).collect();
        here.map(|entry| entry.host).into_iter().chain(far).collect()
    }
}

/// The sessions here are read from D11 itself, so one started a moment ago is found before the
/// joined roster has it.
impl SessionLookup for Joined {
    fn find(&self, r: &SessionRef) -> Option<RosterEntry> {
        match self.ambiguous(r) {
            Some(_) => None,
            None => self.here.find(r).or_else(|| self.far(r)),
        }
    }

    fn ambiguous(&self, r: &SessionRef) -> Option<String> {
        let claimants = self.claimants(r);
        if claimants.len() > 1 {
            let machines = claimants.iter().map(MachineId::as_str).collect::<Vec<_>>().join(" and ");
            return Some(format!("{} names a session on each of {machines}: say which by its id", r.as_str()));
        }
        self.here.ambiguous(r).or_else(|| lock(&self.far).values().find_map(|roster| roster.ambiguous(r)))
    }

    fn watch(&self) -> watch::Receiver<Arc<Roster>> {
        self.joined.subscribe()
    }

    fn ended(&self, r: &SessionRef) -> bool {
        self.here.ended(r) || self.ended_there(r)
    }

    fn get(&self, id: &SessionId) -> Option<RosterEntry> {
        SessionLookup::get(&*self.here, id).or_else(|| lock(&self.far).values().find_map(|roster| roster.get(id).cloned()))
    }
}

/// `P` on the session `id` names, asked by `by`: on the linked machine that hosts it, else `here`.
pub(crate) async fn on_host<P: Procedure, F: Future<Output = Result<P::Output, Refusal>>>(
    joined: &Joined,
    by: &Hand,
    id: &str,
    input: P::Input,
    here: impl FnOnce(P::Input) -> F,
) -> Result<P::Output, Refusal> {
    if let Some(why) = joined.ambiguous(&SessionRef::new(id)) {
        return Err(Refusal { kind: RefusalKind::Invalid, why });
    }
    match joined.host(id) {
        Some(link) => forward::<P>(&link, by, &format!("{id}'s machine"), input).await,
        None if joined.ended_there(&SessionRef::new(id)) => Err(Refusal { kind: RefusalKind::Gone, why: format!("{id} has ended") }),
        None => here(input).await,
    }
}

/// `handed` on the machine it names by `link`, asked by `by`.
pub(crate) async fn hand_off_there(link: &Link, by: &Hand, handed: &HandedOff) -> Answer {
    let input = serde_json::to_value(handed).unwrap_or_default();
    match link.request(by, Request { procedure: HAND_OFF.to_owned(), input }).await {
        Ok(answer) => serde_json::from_value(answer).unwrap_or_else(|error| {
            Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("{HAND_OFF} answered in words this one cannot read: {error}") })
        }),
        Err(fault) => Answer::Refused(Refusal { why: fault.to_string(), kind: RefusalKind::Machine(fault) }),
    }
}

/// The procedures another machine answers without changing anything: what still reads while it updates.
const READS: &[&str] = &[
    wire::Transcript::NAME,
    wire::FilesList::NAME,
    wire::FilesRead::NAME,
    next::SessionsState::NAME,
    next::SessionsHoldings::NAME,
    next::SessionsLanded::NAME,
    next::SessionsRevealed::NAME,
    next::BoardsDrawn::NAME,
    next::TendiesList::NAME,
    next::SessionsStorage::NAME,
    next::ReportsKept::NAME,
    logs::Groups::NAME,
];

/// The rule a machine's link state sets for `procedure` before it is sent. Updating: reads pass and
/// changes are refused, so nothing lands on a daemon about to go. Signed out and away need no rule
/// here: their calls fail at once, each in its own words (`why_not`).
fn may_send(machine: &str, state: &LinkState, procedure: &str) -> Result<(), Refusal> {
    if *state == LinkState::Updating && !READS.contains(&procedure) {
        let reason = MachineReason::Refused { why: "it is updating; try again when it is back".to_owned() };
        let fault = MachineFault { id: machine.to_owned(), procedure: procedure.to_owned(), reason, waited: Duration::ZERO };
        return Err(Refusal { why: fault.to_string(), kind: RefusalKind::Machine(fault) });
    }
    Ok(())
}

/// A failed call's refusal, in the words its reason takes: signed out says to sign in; a machine away
/// says since when.
fn why_not(fault: MachineFault, state: &LinkState) -> Refusal {
    let why = match (&fault.reason, state) {
        (MachineReason::SignedOut, _) => format!("{fault}; sign in to it again"),
        (MachineReason::Unreachable, LinkState::Down { since }) => format!("{fault}; it has been away since {since}"),
        _ => fault.to_string(),
    };
    Refusal { kind: RefusalKind::Machine(fault), why }
}

/// `P` on `link`'s machine, `there`, asked by `by`, whom the far end learns only as the person or not.
pub(crate) async fn forward<P: Procedure>(link: &Link, by: &Hand, there: &str, input: P::Input) -> Result<P::Output, Refusal> {
    let state = link.state();
    may_send(there, &state.borrow(), P::NAME)?;
    let input =
        serde_json::to_value(input).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: format!("{} takes another input: {error}", P::NAME) })?;
    let output = link.request(by, Request { procedure: P::NAME.to_owned(), input }).await;
    let output = output.map_err(|fault| why_not(fault, &state.borrow()))?;
    serde_json::from_value(output)
        .map_err(|error| Refusal { kind: RefusalKind::Unreachable, why: format!("{} answered from {there} in words this one cannot read: {error}", P::NAME) })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::sync::{Arc, Mutex};

    use futures::stream::BoxStream;
    use futures::{FutureExt, StreamExt};
    use serde_json::{Value, json};
    use tend_link::{BoxFuture, FakePipe, Frame, Link, Request, Revision, Served};
    use tend_wire::r#gen::sessions as wire;
    use tend_wire::r#gen::types::SessionsTranscriptInput;
    use tend_wire::next::Hand;
    use tend_world::{MachineId, World};

    /// A far end that keeps the hand each call reached it as.
    #[derive(Default)]
    struct Hands(Mutex<Vec<Hand>>);

    impl Served for Hands {
        fn call(&self, by: Hand, _r: Request) -> BoxFuture<'static, Result<Value, String>> {
            self.0.lock().unwrap().push(by);
            futures::future::ready(Ok(json!({}))).boxed()
        }

        fn frames(&self, _from: Revision) -> BoxStream<'static, Frame> {
            futures::stream::pending::<Frame>().boxed()
        }
    }

    // traces: D16 keep "Updating lets reads through and refuses changes; signed out and away refuse in their own words"
    #[test]
    fn updating_lets_reads_through_and_refuses_changes_and_signed_out_and_away_say_their_own_words() {
        use tend_wire::Procedure;
        use tend_wire::next::{LinkState, MachineFault, MachineReason};
        let at: tend_world::At = "2026-01-05T09:00:00Z".parse().unwrap();
        let fault = |reason| MachineFault { id: "devbox".to_owned(), procedure: "sessions.prompt".to_owned(), reason, waited: std::time::Duration::ZERO };

        let read = super::may_send("devbox", &LinkState::Updating, wire::Transcript::NAME);
        let change = super::may_send("devbox", &LinkState::Updating, wire::Prompt::NAME);
        let up = super::may_send("devbox", &LinkState::Connected, wire::Prompt::NAME);
        let signed_out = super::why_not(fault(MachineReason::SignedOut), &LinkState::SignedOut);
        let away = super::why_not(fault(MachineReason::Unreachable), &LinkState::Down { since: at });

        assert!(read.is_ok() && up.is_ok());
        assert!(change.unwrap_err().why.contains("updating"));
        assert!(signed_out.why.contains("sign in"), "{}", signed_out.why);
        assert!(away.why.contains("2026-01-05"), "{}", away.why);
    }

    // traces: D10 keep "A forwarded call acts as the machine that sent it, never as the person"
    #[tokio::test]
    async fn a_verb_forwarded_for_a_session_reaches_its_host_as_the_callers_hand_never_as_the_person() {
        let fake = World::fake();
        let (devbox, home) = (MachineId::parse("devbox").unwrap(), MachineId::parse("home").unwrap());
        let pipe = FakePipe::default();
        let hands = Arc::new(Hands::default());
        tokio::spawn(tend_link::serve(pipe.serve(&devbox), home.clone(), hands.clone()));
        let link = Link::start(devbox, Arc::new(pipe), fake.world.clone());
        let input = || SessionsTranscriptInput { id: "s-far".to_owned(), read: None, cursor: None, content_id: None, offset: None };

        let _ = super::forward::<wire::Transcript>(&link, &Hand::Tend, "s-far", input()).await;
        let _ = super::forward::<wire::Transcript>(&link, &Hand::Person, "s-far", input()).await;

        assert_eq!(
            *hands.0.lock().unwrap(),
            vec![Hand::Machine(home.to_string()), Hand::Person],
            "a forwarded verb did not reach its host as its caller's hand"
        );
    }
}
