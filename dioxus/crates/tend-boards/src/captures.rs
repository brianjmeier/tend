//! A board drawn as an image by the app that shows it (D21, `D/boards/page-captures.ts`): each pane
//! showing a board listens for an ask to capture it, and a render hands its ask to one pane
//! listening on that board, taking its capture if it answers within [`ANSWER_WITHIN`]. A board no app shows is
//! refused in words, never drawn empty.

use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use futures::FutureExt;
use futures::channel::oneshot;
use futures::future::{BoxFuture, Either, select};
pub use tend_wire::next::CaptureAsk;
use tend_world::{Clock, Ids, Instant, Timers};

use crate::{BoardRef, BoardView, Png, Renderer};

/// How long one listen waits for an ask before the app listens again.
pub const LISTEN_FOR: Duration = Duration::from_secs(20);
/// How long a render waits for a capture once it has asked.
pub const ANSWER_WITHIN: Duration = Duration::from_secs(4);
/// How long an app that just stopped listening still counts as showing its board: the gap
/// between one listen and the next.
pub const BETWEEN_LISTENS: Duration = Duration::from_secs(2);

struct Asked {
    board: BoardRef,
    ask: String,
    answer: oneshot::Sender<Result<Png, String>>,
    /// Whether an app listening was handed it; one not yet handed goes to the next listen.
    handed: bool,
}

#[derive(Default)]
struct Held {
    listening: Vec<(BoardRef, oneshot::Sender<CaptureAsk>)>,
    asked: Vec<Asked>,
    heard: Vec<(BoardRef, Instant)>,
}

pub struct Captures {
    clock: Arc<dyn Clock>,
    timers: Arc<dyn Timers>,
    ids: Arc<dyn Ids>,
    held: Mutex<Held>,
}

impl Captures {
    pub fn new(clock: Arc<dyn Clock>, timers: Arc<dyn Timers>, ids: Arc<dyn Ids>) -> Captures {
        Captures { clock, timers, ids, held: Mutex::default() }
    }

    fn held(&self) -> std::sync::MutexGuard<'_, Held> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The next ask to capture `board`, or `None` once [`LISTEN_FOR`] passes with none.
    pub async fn listen(&self, board: &BoardRef) -> Option<CaptureAsk> {
        let heard = {
            let mut held = self.held();
            if let Some(asked) = held.asked.iter_mut().find(|asked| asked.board == *board && !asked.handed && !asked.answer.is_canceled()) {
                asked.handed = true;
                return Some(CaptureAsk { ask: asked.ask.clone() });
            }
            let (tell, heard) = oneshot::channel();
            held.listening.push((board.clone(), tell));
            heard
        };
        let over = self.timers.sleep_until(self.clock.now() + LISTEN_FOR);
        let ask = match select(heard, over).await {
            Either::Left((Ok(ask), _)) => Some(ask),
            Either::Left((Err(_), _)) | Either::Right(_) => None,
        };
        let now = self.clock.now();
        let mut held = self.held();
        held.listening.retain(|(_, tell)| !tell.is_canceled());
        held.heard.retain(|(on, at)| on != board && now.since(*at) < BETWEEN_LISTENS);
        held.heard.push((board.clone(), now));
        ask
    }

    /// The capture an app took for `ask`, or its words for why it took none; one no render waits on
    /// any longer is refused.
    ///
    /// # Errors
    /// When no render waits on `ask`: it was answered, or its render gave up.
    pub fn answer(&self, ask: &str, shot: Result<Png, String>) -> Result<(), String> {
        let mut held = self.held();
        let at = held.asked.iter().position(|asked| asked.ask == ask).ok_or_else(|| format!("no render waits on {ask}: it was answered or gave up"))?;
        let asked = held.asked.swap_remove(at);
        asked.answer.send(shot).map_err(|_| format!("the render that asked {ask} gave up"))
    }

    fn shown(&self, held: &Held, board: &BoardRef) -> bool {
        let now = self.clock.now();
        held.listening.iter().any(|(on, tell)| on == board && !tell.is_canceled())
            || held.heard.iter().any(|(on, at)| on == board && now.since(*at) < BETWEEN_LISTENS)
    }

    async fn capture(&self, board: &BoardRef) -> Result<Png, String> {
        let ask = format!("capture-{}", self.ids.mint());
        let answered = {
            let mut held = self.held();
            if !self.shown(&held, board) {
                return Err("no Tend app shows this board now; open it in the app and read it again".to_owned());
            }
            let (answer, answered) = oneshot::channel();
            let mut handed = false;
            while !handed {
                let Some(at) = held.listening.iter().position(|(on, tell)| on == board && !tell.is_canceled()) else { break };
                let (_, tell) = held.listening.swap_remove(at);
                handed = tell.send(CaptureAsk { ask: ask.clone() }).is_ok();
            }
            held.asked.push(Asked { board: board.clone(), ask: ask.clone(), answer, handed });
            answered
        };
        let over = self.timers.sleep_until(self.clock.now() + ANSWER_WITHIN);
        let png = match select(answered, over).await {
            Either::Left((Ok(Ok(png)), _)) => Ok(png),
            Either::Left((Ok(Err(why)), _)) => Err(format!("the app showing this board took no capture: {why}")),
            Either::Left((Err(_), _)) | Either::Right(_) => {
                Err(format!("the app showing this board took no capture within {} seconds", ANSWER_WITHIN.as_secs()))
            }
        };
        self.held().asked.retain(|asked| asked.ask != ask);
        png
    }
}

impl Renderer for Captures {
    fn render<'a>(&'a self, board: &'a BoardRef, _view: &'a BoardView) -> BoxFuture<'a, Result<Png, String>> {
        self.capture(board).boxed()
    }
}
