//! The person's look at a board (D21): a pane showing a board says so and renews it while it stays
//! there, so an agent reading its board hears who is looking; a look not renewed lapses.

use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use tend_view::{BoardPath, Subject};
use tend_world::{Clock, Timers};

use crate::catalog::conversation::composer::Call;

/// How often a shown board's look is renewed, well inside the daemon's 30 s.
pub const RENEW: Duration = Duration::from_secs(10);

/// The daemon's `boards.look`.
pub trait Presence {
    fn look<'a>(&'a self, board: &'a Subject) -> Call<'a, ()>;
}

/// Looks at `board` now and every [`RENEW`] after, for as long as it runs.
pub async fn keep_looking(presence: &dyn Presence, board: &Subject, clock: &dyn Clock, timers: &dyn Timers) {
    loop {
        if let Err(why) = presence.look(board).await {
            tracing::debug!(why, "the board's look was not renewed");
        }
        timers.sleep_until(clock.now() + RENEW).await;
    }
}

/// The board `path` shows, looked at while it shows it; a root with no `Presence` (a fixture's)
/// says nothing.
pub fn use_looking(path: Signal<BoardPath>) {
    let presence = try_use_context::<Rc<dyn Presence>>();
    let clock = try_use_context::<Arc<dyn Clock>>();
    let timers = try_use_context::<Arc<dyn Timers>>();
    use_resource(move || {
        let board = path.read().open_board();
        let (presence, clock, timers) = (presence.clone(), clock.clone(), timers.clone());
        async move {
            let (Some(presence), Some(clock), Some(timers)) = (presence, clock, timers) else { return };
            keep_looking(presence.as_ref(), &board, clock.as_ref(), timers.as_ref()).await;
        }
    });
}
