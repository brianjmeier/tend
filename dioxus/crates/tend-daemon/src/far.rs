//! The far end of every link to this machine (D10's `Served`): a session verb another machine
//! forwards here runs here, on the sessions this daemon holds, the open asks here are read and
//! answered (an answer undone while its Undo lasts), a code Tendy another machine's person starts
//! here starts, the mail waiting here for home is collected, the sessions here are listed, and the
//! board streams from a revision.
//! The procedures are the ones the server registers for the person's app; a refusal crosses in its
//! own words.

use std::future::Future;
use std::sync::Arc;

use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use serde_json::Value;
use tend_asks::{Asks, OPEN};
use tend_boards::Boards;
use tend_files::Desk;
use tend_gardens::Gardens;
use tend_link::{BoxFuture, Frame, Request, Revision, Served};
use tend_mail::{COLLECT, DELIVER, Mail};
use tend_models::Models;
use tend_sdk::{Brief, Caller, SessionLookup, SessionRef, Verb, Verbs, Work};
use tend_serve::Snapshot;
use tend_settings::Settings;
use tend_tendies::Tendies;
use tend_wire::Procedure;
use tend_wire::r#gen::logs;
use tend_wire::r#gen::sessions as wire;
use tend_wire::next::{
    AsksAnswer, AsksUndo, BoardsDrawn, FilesWrite, GardensCreate, GardensEnd, GardensKeepOpen, GardensList, GardensSafety, GardensSettings, HOME_SCARF, Hand,
    Refusal, RefusalKind, ReportsKept, ScarfId, SessionsHoldings, SessionsLanded, SessionsRevealed, SessionsSpawnOn, SessionsState, SessionsStorage,
    SettingsWrite, TendiesList, TendiesStart, UndoOf,
};
use tokio::sync::watch;

use crate::lookup::{HAND_OFF, HandedOff, ROSTER, listed};
use crate::sessions::Sessions;

pub(crate) struct Forwarded {
    pub(crate) sessions: Arc<Sessions>,
    /// D11's sessions here, which another machine lists and reads.
    pub(crate) here: Arc<tend_sessions::Sessions>,
    /// D29, whose desks here another machine's person lists, reads and writes.
    pub(crate) desk: Arc<Desk>,
    /// D6, which says how a session here landed.
    pub(crate) models: Arc<Models>,
    /// D21, whose boards here another machine's person reads.
    pub(crate) boards: Arc<Boards>,
    /// D26, which delivers the home mail another machine forwards, once per key.
    pub(crate) mail: Arc<Mail>,
    /// D27, whose open asks here another machine's Home collects.
    pub(crate) asks: Arc<Asks>,
    /// D24, which starts the code Tendies another machine's person starts here.
    pub(crate) tendies: Arc<Tendies>,
    /// D20: the gardens that live here, which only this machine keeps and checks.
    pub(crate) gardens: Result<Arc<Gardens>, Refusal>,
    /// D31, what each garden here chose.
    pub(crate) settings: Arc<Settings>,
    /// The verbs a hand-off another machine sends here runs through.
    pub(crate) verbs: Arc<dyn Verbs>,
    /// D30's log groups here, which another machine's scarf reads.
    pub(crate) logs: tend_diagnostics::Diagnostics,
    /// This machine, as those groups name it.
    pub(crate) machine: tend_world::MachineId,
    /// The templates this machine's gardens open on.
    pub(crate) templates: Arc<tend_templates::Templates>,
    /// The runtime whose kept state a garden here shows, and forgets when it ends.
    pub(crate) runtime: tend_runtime::Runtime,
    /// What Tend's sessions and clones take of this machine's disk, for its storage line.
    pub(crate) disk: Arc<crate::disk::Disk>,
}

impl Served for Forwarded {
    // shortcut: the session verbs take no hand yet, so `by` reaches only mail, answers and a code Tendy's start, until D11's verbs
    // take the caller and a forwarded call runs as the hand D10 hands in.
    fn call(&self, by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        let (s, mail, asks, tendies) = (self.sessions.clone(), self.mail.clone(), self.asks.clone(), self.tendies.clone());
        let (logs, machine) = (self.logs.clone(), self.machine.clone());
        let (here, desk, models, boards) = (self.here.clone(), self.desk.clone(), self.models.clone(), self.boards.clone());
        let (gardens, settings, templates, verbs) = (self.gardens.clone(), self.settings.clone(), self.templates.clone(), self.verbs.clone());
        let (runtime, disk) = (self.runtime.clone(), self.disk.clone());
        async move {
            match r.procedure.as_str() {
                DELIVER => serde_json::to_value(mail.deliver(by, r.input).await).map_err(|error| format!("{DELIVER} answered what it cannot write: {error}")),
                COLLECT => serde_json::to_value(mail.collect(by, r.input).await).map_err(|error| format!("{COLLECT} answered what it cannot write: {error}")),
                ROSTER => listed(&here.watch().borrow()),
                OPEN => serde_json::to_value(asks.here()).map_err(|error| format!("{OPEN} answered what it cannot write: {error}")),
                AsksUndo::NAME => {
                    let undo = serde_json::from_value::<UndoOf>(r.input).map_err(|error| format!("{} takes another input: {error}", AsksUndo::NAME))?;
                    serde_json::to_value(asks.undo(&undo.ask, &by).await).map_err(|error| format!("{} answered what it cannot write: {error}", AsksUndo::NAME))
                }
                ReportsKept::NAME => run::<ReportsKept, _>(r.input, |_| async move { Ok(vec![crate::reads::own_reports(&logs, &machine)]) }).await,
                SessionsStorage::NAME => run::<SessionsStorage, _>(r.input, |_| async move { Ok(vec![crate::reads::own_storage(&here, &disk).await]) }).await,
                TendiesList::NAME => {
                    serde_json::to_value(tendies.list()).map_err(|error| format!("{} answered what it cannot write: {error}", TendiesList::NAME))
                }
                logs::Groups::NAME => run::<logs::Groups, _>(r.input, |_| async move { Ok(crate::log_groups(&machine, logs.groups())) }).await,
                TendiesStart::NAME => {
                    run::<TendiesStart, _>(r.input, |input| async move {
                        gardens?.holds(&input.garden, &input.scarf)?;
                        Ok(crate::reads::start_tendy(&tendies, input, &by).await)
                    })
                    .await
                }
                wire::Spawn::NAME => run::<wire::Spawn, _>(r.input, |input| async move { s.spawn(input).await }).await,
                SessionsSpawnOn::NAME => {
                    run::<SessionsSpawnOn, _>(r.input, |on| async move {
                        let scarf = ScarfId::parse(&on.spawn.station_id).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: error.to_string() })?;
                        gardens?.holds(&on.garden, &scarf)?;
                        s.spawn_in(on.garden, on.spawn).await
                    })
                    .await
                }
                HAND_OFF => {
                    let HandedOff { garden, to, title, brief } =
                        serde_json::from_value(r.input).map_err(|error| format!("{HAND_OFF} takes another input: {error}"))?;
                    let caller = Caller { who: by, scarf: HOME_SCARF, garden: garden.clone() };
                    let work = Work { title, brief: Brief::new(brief), report: None };
                    serde_json::to_value(verbs.act(&caller, Verb::HandOff { garden, to, work }).await)
                        .map_err(|error| format!("{HAND_OFF} answered what it cannot write: {error}"))
                }
                GardensList::NAME => {
                    run::<GardensList, _>(r.input, |_| async move { Ok(crate::catalog::listed(&runtime, &settings, &templates, gardens?.list())) }).await
                }
                GardensCreate::NAME => {
                    run::<GardensCreate, _>(
                        r.input,
                        |new| async move { crate::catalog::create(&*gardens?, &tendies, &machine, new).await.map(|(done, _)| done) },
                    )
                    .await
                }
                GardensKeepOpen::NAME => run::<GardensKeepOpen, _>(r.input, |of| async move { crate::reads::done(gardens?.keep_open(&of.garden).await) }).await,
                GardensEnd::NAME => {
                    run::<GardensEnd, _>(r.input, |ending| async move {
                        crate::end_garden(&*gardens?, &tendies, &boards, &settings, &templates, &runtime, ending).await
                    })
                    .await
                }
                GardensSettings::NAME => {
                    run::<GardensSettings, _>(r.input, |of| async move {
                        gardens?.picks(&of.garden)?;
                        Ok(settings.own(&of.garden))
                    })
                    .await
                }
                GardensSafety::NAME => {
                    run::<GardensSafety, _>(r.input, |input| async move { crate::catalog::switch_safety(&*gardens?, &settings, input).await }).await
                }
                SettingsWrite::NAME => {
                    run::<SettingsWrite, _>(r.input, |input| async move {
                        let gardens = gardens?;
                        gardens.picks(&input.garden)?;
                        crate::catalog::alone(&gardens, &settings, &input.garden, &input.id, &input.value)?;
                        crate::reads::done(settings.write(tend_settings::Scope::Garden(input.garden.clone()), &input.id, &input.path, input.value).await)
                    })
                    .await
                }
                wire::Prompt::NAME => run::<wire::Prompt, _>(r.input, |input| async move { crate::asks::prompt(&s, &asks, input).await }).await,
                wire::Recall::NAME => run::<wire::Recall, _>(r.input, |input| async move { s.recall(input).await }).await,
                wire::Transcript::NAME => run::<wire::Transcript, _>(r.input, |input| async move { s.transcript(&input).await }).await,
                wire::Abort::NAME => run::<wire::Abort, _>(r.input, |input| async move { s.abort(input).await }).await,
                wire::Delete::NAME => run::<wire::Delete, _>(r.input, |input| async move { s.delete(input).await }).await,
                wire::Rest::NAME => run::<wire::Rest, _>(r.input, |input| async move { s.rest(input).await }).await,
                wire::Revive::NAME => run::<wire::Revive, _>(r.input, |input| async move { s.revive(input).await }).await,
                SessionsState::NAME => run::<SessionsState, _>(r.input, |input| async move { crate::reads::state(&here, &input.session) }).await,
                wire::FilesList::NAME => run::<wire::FilesList, _>(r.input, |input| async move { crate::reads::tree(&desk, &here, input).await }).await,
                wire::FilesRead::NAME => run::<wire::FilesRead, _>(r.input, |input| async move { crate::reads::read(&desk, &here, input).await }).await,
                wire::Move::NAME => {
                    run::<wire::Move, _>(r.input, |input| async move {
                        if let (Some(session), Ok(scarf)) = (here.find(&SessionRef::new(input.id.as_str())), ScarfId::parse(&input.station_id)) {
                            gardens?.holds(&session.garden, &scarf)?;
                        }
                        s.move_to(input).await
                    })
                    .await
                }
                wire::Await::NAME => run::<wire::Await, _>(r.input, |input| async move { s.awaited(input).await }).await,
                wire::Show::NAME => run::<wire::Show, _>(r.input, |input| async move { crate::shown(&here, &input.id) }).await,
                SessionsHoldings::NAME => run::<SessionsHoldings, _>(r.input, |input| async move { crate::holdings(&here, &input.session) }).await,
                SessionsLanded::NAME => run::<SessionsLanded, _>(r.input, |input| async move { crate::reads::landed(&here, &models, &input.session) }).await,
                FilesWrite::NAME => run::<FilesWrite, _>(r.input, |input| async move { crate::reads::write(&desk, input).await }).await,
                SessionsRevealed::NAME => run::<SessionsRevealed, _>(r.input, |input| async move { Ok(crate::reads::revealed(&desk, &input.session)) }).await,
                BoardsDrawn::NAME => run::<BoardsDrawn, _>(r.input, |input| async move { Ok(crate::reads::drawn(&boards, &input.board)) }).await,
                AsksAnswer::NAME => run::<AsksAnswer, _>(r.input, |input| async move { crate::reads::answer_here(&asks, input).await }).await,
                wire::AnswerAsk::NAME => run::<wire::AnswerAsk, _>(r.input, |input| async move { crate::asks::answer_here(&asks, input, by).await }).await,
                other => Err(format!("{other} is not a procedure this machine runs for another")),
            }
        }
        .boxed()
    }

    fn frames(&self, from: Revision) -> BoxStream<'static, Frame> {
        board_past(self.sessions.board(), from)
    }
}

async fn run<P: Procedure, F: Future<Output = Result<P::Output, Refusal>>>(input: Value, verb: impl FnOnce(P::Input) -> F) -> Result<Value, String> {
    let input = serde_json::from_value::<P::Input>(input).map_err(|error| format!("{} takes another input: {error}", P::NAME))?;
    let output = verb(input).await.map_err(|refusal| refusal.why)?;
    serde_json::to_value(output).map_err(|error| format!("{} answered what it cannot write: {error}", P::NAME))
}

/// Each board past `from`, the one standing now first; it ends when the board does.
fn board_past(board: watch::Receiver<Snapshot>, from: Revision) -> BoxStream<'static, Frame> {
    futures::stream::unfold((board, from), |(mut board, at)| async move {
        loop {
            let snapshot = board.borrow_and_update().clone();
            let revision = Revision(snapshot.revision);
            if revision > at {
                return Some((Frame { revision, body: snapshot.rows }, (board, revision)));
            }
            board.changed().await.ok()?;
        }
    })
    .boxed()
}
