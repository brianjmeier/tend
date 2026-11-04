//! The person's look at a board (D21): renewed while a pane shows it.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::cell::RefCell;

use futures::future::{Either, select};
use tend_app::catalog::conversation::composer::Call;
use tend_app::presence::{Presence, RENEW, keep_looking};
use tend_view::Subject;
use tend_world::FakeWorld;

#[derive(Default)]
struct Daemon {
    looks: RefCell<Vec<Subject>>,
}

impl Presence for Daemon {
    fn look<'a>(&'a self, board: &'a Subject) -> Call<'a, ()> {
        self.looks.borrow_mut().push(board.clone());
        Box::pin(async { Ok(()) })
    }
}

async fn until(daemon: &Daemon, looks: usize) {
    while daemon.looks.borrow().len() < looks {
        tokio::task::yield_now().await;
    }
}

// traces: A24 keep "A pane showing a board looks at it"
#[tokio::test]
async fn a_shown_board_is_looked_at_at_once_and_again_each_renewal() {
    let fake = FakeWorld::new();
    let daemon = Daemon::default();
    let board = Subject::Home;

    let looking = Box::pin(keep_looking(&daemon, &board, fake.world.clock.as_ref(), fake.world.timers.as_ref()));
    let drive = Box::pin(async {
        until(&daemon, 1).await;
        fake.clock.advance(RENEW);
        until(&daemon, 2).await;
    });
    let ended = select(looking, drive).await;

    assert!(matches!(ended, Either::Right(_)), "looking never ends by itself");
    assert_eq!(*daemon.looks.borrow(), [Subject::Home, Subject::Home]);
}
