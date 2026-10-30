//! The far end of every link to this machine (D10's `Served`): a session verb another machine
//! forwards here runs here, on the sessions this daemon holds, and the board streams from a revision.
//! The procedures are the ones the server registers for the person's app; a refusal crosses in its
//! own words.

use std::future::Future;
use std::sync::Arc;

use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use serde_json::Value;
use tend_link::{BoxFuture, Frame, MachineId, Request, Revision, Served};
use tend_serve::Snapshot;
use tend_wire::Procedure;
use tend_wire::r#gen::sessions as wire;
use tend_wire::next::Refusal;
use tokio::sync::watch;

use crate::sessions::Sessions;

pub(crate) struct Forwarded {
    pub(crate) sessions: Arc<Sessions>,
}

impl Served for Forwarded {
    // shortcut: the verbs take no hand yet, so `_by` reaches none of them, until D11's verbs take
    // the caller and a forwarded call runs as that machine's hand.
    fn call(&self, _by: &MachineId, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        let s = self.sessions.clone();
        async move {
            match r.procedure.as_str() {
                wire::Spawn::NAME => run::<wire::Spawn, _>(r.input, |input| async move { s.spawn(input).await }).await,
                wire::Prompt::NAME => run::<wire::Prompt, _>(r.input, |input| async move { s.prompt(input).await }).await,
                wire::Recall::NAME => run::<wire::Recall, _>(r.input, |input| async move { s.recall(input).await }).await,
                wire::Transcript::NAME => run::<wire::Transcript, _>(r.input, |input| async move { s.transcript(&input) }).await,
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
                return Some((Frame { revision, body: snapshot.stations }, (board, revision)));
            }
            board.changed().await.ok()?;
        }
    })
    .boxed()
}
