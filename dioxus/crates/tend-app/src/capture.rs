//! A pane drawing its board for an agent (D21): while a pane shows a board, it listens for the
//! daemon's ask to capture it, takes a picture of itself and answers with it, so `board.image`
//! reads the board as the person sees it.

use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use tend_view::{BoardPath, Subject};
use tend_wire::next::CaptureAsk;
use tend_world::{Clock, Timers};

use crate::catalog::conversation::composer::Call;

/// How long a pane waits before it listens again after the daemon did not answer.
pub const RETRY: Duration = Duration::from_secs(5);

/// The daemon's `boards.captureListen` and `boards.captureAnswer`.
pub trait CaptureAsks {
    fn listen<'a>(&'a self, board: &'a Subject) -> Call<'a, Option<CaptureAsk>>;
    /// Answers `ask` with the picture taken, or with why none was.
    fn answer<'a>(&'a self, ask: &'a str, shot: Result<Vec<u8>, String>) -> Call<'a, ()>;
}

/// Where on the window a pane stands, in CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Takes a picture of a part of the window as a PNG.
pub trait Camera {
    fn shoot(&self, rect: Rect) -> Call<'_, Vec<u8>>;
}

/// A picture of the rect `place` reads now, or why none was taken.
async fn shot<F>(camera: &dyn Camera, place: &F) -> Result<Vec<u8>, String>
where
    F: AsyncFn() -> Option<Rect>,
{
    let rect = place().await.ok_or("the pane is not on the window")?;
    camera.shoot(rect).await
}

/// Listens for asks to capture `board` and answers each with a picture of the rect `place` reads
/// then, or with why it could take none, for as long as it runs. A listen the daemon refuses waits [`RETRY`] before the next.
pub async fn keep_capturing<F>(asks: &dyn CaptureAsks, camera: &dyn Camera, board: &Subject, place: F, clock: &dyn Clock, timers: &dyn Timers)
where
    F: AsyncFn() -> Option<Rect>,
{
    loop {
        match asks.listen(board).await {
            Ok(None) => {}
            Ok(Some(ask)) => {
                if let Err(why) = asks.answer(&ask.ask, shot(camera, &place).await).await {
                    tracing::debug!(why, "the board's capture was not taken");
                }
            }
            Err(why) => {
                tracing::debug!(why, "the daemon did not hear the pane listen for captures");
                timers.sleep_until(clock.now() + RETRY).await;
            }
        }
    }
}

/// The board `path` shows, captured on the daemon's ask from the pane `mounted` holds once it is
/// laid out; a root with no `CaptureAsks` or `Camera` (a fixture's, the phone's) captures nothing.
pub fn use_capturing(path: Signal<BoardPath>, mounted: Signal<Option<Rc<MountedData>>>) {
    let asks = try_use_context::<Rc<dyn CaptureAsks>>();
    let camera = try_use_context::<Rc<dyn Camera>>();
    let clock = try_use_context::<Arc<dyn Clock>>();
    let timers = try_use_context::<Arc<dyn Timers>>();
    let board = use_memo(move || path.read().open_board());
    use_resource(move || {
        let (board, laid) = (board(), mounted.read().is_some());
        let (asks, camera, clock, timers) = (asks.clone(), camera.clone(), clock.clone(), timers.clone());
        async move {
            let (true, Some(asks), Some(camera), Some(clock), Some(timers)) = (laid, asks, camera, clock, timers) else { return };
            let place = async || {
                let pane = mounted.peek().clone()?;
                let rect = pane.get_client_rect().await.ok()?;
                Some(Rect { x: rect.origin.x, y: rect.origin.y, width: rect.size.width, height: rect.size.height })
            };
            keep_capturing(asks.as_ref(), camera.as_ref(), &board, place, clock.as_ref(), timers.as_ref()).await;
        }
    });
}
