//! The far end of every link to this machine (D10's `Served`): a session verb another machine
//! forwards here runs here, on the sessions this daemon holds, the open asks here are read and
//! answered (an answer undone while its Undo lasts), a code Tendy another machine's person starts
//! here starts, and the board streams from a revision.
//! The procedures are the ones the server registers for the person's app; a refusal crosses in its
//! own words.

use std::future::Future;
use std::sync::Arc;

use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use serde_json::Value;
use tend_asks::{Asks, OPEN};
use tend_link::{BoxFuture, Frame, Request, Revision, Served};
use tend_mail::{DELIVER, Mail};
use tend_serve::Snapshot;
use tend_tendies::Tendies;
use tend_wire::Procedure;
use tend_wire::r#gen::sessions as wire;
use tend_wire::next::{Answer, AsksUndo, Hand, Refusal, RefusalKind, TendiesStart, TendyStart, UndoOf};
use tokio::sync::watch;

use crate::sessions::Sessions;

pub(crate) struct Forwarded {
    pub(crate) sessions: Arc<Sessions>,
    /// D26, which delivers the home mail another machine forwards, once per key.
    pub(crate) mail: Arc<Mail>,
    /// D27, whose open asks here another machine's Home collects.
    pub(crate) asks: Arc<Asks>,
    /// D24, which starts the code Tendies another machine's person starts here.
    pub(crate) tendies: Arc<Tendies>,
}

impl Served for Forwarded {
    // shortcut: the session verbs take no hand yet, so `by` reaches only mail, answers and a code Tendy's start, until D11's verbs
    // take the caller and a forwarded call runs as the hand D10 hands in.
    fn call(&self, by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        let (s, mail, asks, tendies) = (self.sessions.clone(), self.mail.clone(), self.asks.clone(), self.tendies.clone());
        async move {
            match r.procedure.as_str() {
                DELIVER => serde_json::to_value(mail.deliver(by, r.input).await).map_err(|error| format!("{DELIVER} answered what it cannot write: {error}")),
                OPEN => serde_json::to_value(asks.here()).map_err(|error| format!("{OPEN} answered what it cannot write: {error}")),
                AsksUndo::NAME => {
                    let undo = serde_json::from_value::<UndoOf>(r.input).map_err(|error| format!("{} takes another input: {error}", AsksUndo::NAME))?;
                    serde_json::to_value(asks.undo(&undo.ask, &by)).map_err(|error| format!("{} answered what it cannot write: {error}", AsksUndo::NAME))
                }
                TendiesStart::NAME => run::<TendiesStart, _>(r.input, |input| async move { Ok(start_tendy(&tendies, input, by).await) }).await,
                wire::Spawn::NAME => run::<wire::Spawn, _>(r.input, |input| async move { s.spawn(input).await }).await,
                wire::Prompt::NAME => run::<wire::Prompt, _>(r.input, |input| async move { s.prompt(input).await }).await,
                wire::Recall::NAME => run::<wire::Recall, _>(r.input, |input| async move { s.recall(input).await }).await,
                wire::Transcript::NAME => run::<wire::Transcript, _>(r.input, |input| async move { s.transcript(&input) }).await,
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

/// D24's start of a code Tendy another machine forwards: only the person starts one.
async fn start_tendy(tendies: &Tendies, input: TendyStart, by: Hand) -> Answer {
    if by != Hand::Person {
        return Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "only the person starts a code Tendy".to_owned() });
    }
    crate::reads::start_tendy(tendies, input).await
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
                return Some((Frame { revision, body: snapshot.stations }, (board, revision)));
            }
            board.changed().await.ok()?;
        }
    })
    .boxed()
}
