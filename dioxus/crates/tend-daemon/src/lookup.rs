//! The roster D26 reads: D11's sessions here, joined with the sessions each linked machine hosts,
//! each with `host` that machine. Home reads a machine's sessions again whenever its board moves,
//! and runs the person's session verbs on the machine that hosts the session.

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
use tend_wire::Procedure;
use tend_wire::next::{GardenId, Refusal, RefusalKind, ScarfId, SessionId, WorkState};
use tend_world::{MachineId, World};
use tokio::sync::watch;

use crate::sessions::lock;

/// The procedure a linked machine runs to list the sessions it hosts.
/// shortcut: R2 names it and mirrors `RosterEntry` as `Listed`, and only D26 and the person's
/// transcript, prompt and recall read the joined roster, until D11's `host_of` and listing know
/// the linked machines and every reader gets them.
pub(crate) const ROSTER: &str = "sessions.roster";

/// How long a machine whose sessions could not be read waits before it is read again.
pub(crate) const READ_AGAIN: Duration = Duration::from_secs(5);

/// A session as its host lists it for another machine, which names the host itself.
#[derive(Serialize, Deserialize)]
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

pub(crate) struct Joined {
    w: World,
    here: Arc<tend_sessions::Sessions>,
    links: Links,
    /// The sessions each linked machine hosted when last read.
    far: Mutex<BTreeMap<MachineId, Roster>>,
    /// The board rows each linked machine drew for those sessions when last read.
    shown: Mutex<BTreeMap<MachineId, Vec<FarRow>>>,
    /// The sessions a linked machine listed once and lists no longer: ended there.
    /// shortcut: kept until the daemon stops, until D11 answers `ended` for a linked machine's sessions.
    ended: Mutex<Roster>,
    board: watch::Sender<Vec<FarRow>>,
    joined: watch::Sender<Arc<Roster>>,
}

impl Joined {
    pub(crate) fn new(w: World, here: Arc<tend_sessions::Sessions>, links: Links) -> Joined {
        let joined = watch::Sender::new(here.watch().borrow().clone());
        Joined { w, here, links, far: Mutex::default(), shown: Mutex::default(), ended: Mutex::default(), board: watch::Sender::new(Vec::new()), joined }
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
            lock(&self.far).retain(|machine, _| now.contains_key(machine));
            lock(&self.shown).retain(|machine, _| now.contains_key(machine));
            self.publish();
            let followed = join_all(now.iter().map(|(machine, link)| self.follow_one(machine, link)));
            tokio::select! {
                _ = followed => return,
                changed = links.changed() => if changed.is_err() {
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
        let entries: Vec<RosterEntry> = listed
            .into_iter()
            .map(|Listed { id, callsign, scarf, garden, worktree, state, parent }| RosterEntry {
                id,
                callsign,
                scarf,
                garden,
                host: machine.clone(),
                worktree,
                state,
                parent,
            })
            .collect();
        lock(&self.shown).insert(machine.clone(), rows_of(machine, board, &entries));
        let before = lock(&self.far).insert(machine.clone(), Roster { entries: entries.clone() }).map(|roster| roster.entries).unwrap_or_default();
        lock(&self.ended).entries.extend(before.into_iter().filter(|was| !entries.iter().any(|is| is.id == was.id)));
        self.publish();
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
        let far = lock(&self.far);
        let mut claims = far.values().filter_map(|roster| roster.find(r));
        let first = claims.next().cloned();
        if claims.next().is_some() || (first.is_some() && self.here.find(r).is_some()) { None } else { first }
    }

    /// Every machine that claims `r`, this one first.
    fn claimants(&self, r: &SessionRef) -> Vec<MachineId> {
        let far: Vec<MachineId> = lock(&self.far).iter().filter(|(_, roster)| roster.find(r).is_some()).map(|(machine, _)| machine.clone()).collect();
        self.here.find(r).map(|entry| entry.host).into_iter().chain(far).collect()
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
        (claimants.len() > 1).then(|| {
            let machines = claimants.iter().map(MachineId::as_str).collect::<Vec<_>>().join(" and ");
            format!("{} names a session on each of {machines}: say which by its id", r.as_str())
        })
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

/// `P` on `link`'s machine, `there`, asked by `by`, whom the far end learns only as the person or not.
pub(crate) async fn forward<P: Procedure>(link: &Link, by: &Hand, there: &str, input: P::Input) -> Result<P::Output, Refusal> {
    let input =
        serde_json::to_value(input).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: format!("{} takes another input: {error}", P::NAME) })?;
    let output = link.request(by, Request { procedure: P::NAME.to_owned(), input }).await;
    let output = output.map_err(|fault| Refusal { kind: RefusalKind::Machine(fault.clone()), why: fault.to_string() })?;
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
