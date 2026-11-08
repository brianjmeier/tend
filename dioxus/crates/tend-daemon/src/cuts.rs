//! The turn events D28 is handed: D5's own, but a stop Tend makes (a refusal that reached the gate's
//! limit) first marks the session's running `code.run` stopped, so the refused call's answer cuts it
//! (TS 397b81b71, SC-03). D30's saved code is composed after the gate, so it is set once composed.

use std::sync::{Arc, OnceLock, Weak};

use futures::future::BoxFuture;
use futures::stream::BoxStream;
use tend_isolate::saved::Saved;
use tend_programs::{Route, TurnEvent, TurnEvents};
use tend_wire::next::{Hand, Refusal, SessionId};

pub(crate) struct CutsCode {
    pub(crate) turns: Arc<dyn TurnEvents>,
    pub(crate) saved: OnceLock<Weak<Saved>>,
}

impl TurnEvents for CutsCode {
    fn subscribe(&self) -> BoxStream<'static, (SessionId, TurnEvent)> {
        self.turns.subscribe()
    }

    fn switch(&self, s: &SessionId, to: Route) -> BoxFuture<'_, Result<(), Refusal>> {
        self.turns.switch(s, to)
    }

    fn ask_again(&self, s: &SessionId) -> BoxFuture<'_, Result<(), Refusal>> {
        self.turns.ask_again(s)
    }

    fn notify(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>> {
        self.turns.notify(s, words)
    }

    fn wake(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>> {
        self.turns.wake(s, words)
    }

    fn note(&self, s: &SessionId, text: String, detail: serde_json::Value) -> BoxFuture<'_, Result<(), Refusal>> {
        self.turns.note(s, text, detail)
    }

    fn stop(&self, s: &SessionId, by: Hand) -> BoxFuture<'_, Result<(), Refusal>> {
        if let (Hand::Tend, Some(saved)) = (&by, self.saved.get().and_then(Weak::upgrade)) {
            saved.turn_stopped(s);
        }
        self.turns.stop(s, by)
    }
}
