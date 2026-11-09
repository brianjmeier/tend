//! A pane drawing its board for an agent (D21): it answers the daemon's ask with its own picture.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::cell::RefCell;
use std::collections::VecDeque;

use futures::future::{Either, select};
use tend_app::capture::{Camera, CaptureAsks, RETRY, Rect, keep_capturing};
use tend_app::catalog::conversation::composer::Call;
use tend_view::Subject;
use tend_wire::next::CaptureAsk;
use tend_world::FakeWorld;

/// A pane's answer to one ask: its picture, or why it took none.
type Shot = Result<Vec<u8>, String>;

/// A daemon that answers each listen from `heard` in turn, then never again.
#[derive(Default)]
struct Daemon {
    heard: RefCell<VecDeque<Result<Option<CaptureAsk>, String>>>,
    listens: RefCell<Vec<Subject>>,
    answers: RefCell<Vec<(String, Shot)>>,
}

impl CaptureAsks for Daemon {
    fn listen<'a>(&'a self, board: &'a Subject) -> Call<'a, Option<CaptureAsk>> {
        self.listens.borrow_mut().push(board.clone());
        let next = self.heard.borrow_mut().pop_front();
        Box::pin(async move {
            match next {
                Some(heard) => heard,
                None => futures::future::pending().await,
            }
        })
    }

    fn answer<'a>(&'a self, ask: &'a str, shot: Result<Vec<u8>, String>) -> Call<'a, ()> {
        self.answers.borrow_mut().push((ask.to_owned(), shot));
        Box::pin(async { Ok(()) })
    }
}

/// A camera that draws the rect it was pointed at as its bytes.
#[derive(Default)]
struct Shots {
    taken: RefCell<Vec<Rect>>,
}

impl Camera for Shots {
    fn shoot(&self, rect: Rect) -> Call<'_, Vec<u8>> {
        self.taken.borrow_mut().push(rect);
        Box::pin(async move { Ok(format!("{}x{}", rect.width, rect.height).into_bytes()) })
    }
}

fn ask(id: &str) -> Result<Option<CaptureAsk>, String> {
    Ok(Some(CaptureAsk { ask: id.to_owned() }))
}

const PANE: Rect = Rect { x: 0.0, y: 40.0, width: 640.0, height: 860.0 };

#[tokio::test]
async fn a_pane_answers_each_ask_with_a_picture_of_itself_and_listens_again_after_a_quiet_wait() {
    let fake = FakeWorld::new();
    let daemon = Daemon::default();
    daemon.heard.borrow_mut().extend([ask("capture-1"), Ok(None), ask("capture-2")]);
    let camera = Shots::default();
    let board = Subject::Home;

    let capturing = Box::pin(keep_capturing(&daemon, &camera, &board, async || Some(PANE), fake.world.clock.as_ref(), fake.world.timers.as_ref()));
    let drive = Box::pin(async {
        while daemon.answers.borrow().len() < 2 {
            tokio::task::yield_now().await;
        }
    });
    let ended = select(capturing, drive).await;

    assert!(matches!(ended, Either::Right(_)), "capturing never ends by itself");
    assert_eq!(*daemon.answers.borrow(), [("capture-1".to_owned(), Ok(b"640x860".to_vec())), ("capture-2".to_owned(), Ok(b"640x860".to_vec()))]);
    assert_eq!(*camera.taken.borrow(), [PANE, PANE]);
    assert!(daemon.listens.borrow().iter().all(|listened| *listened == Subject::Home));
}

#[tokio::test]
async fn a_listen_the_daemon_refuses_waits_before_the_next_and_a_pane_off_the_window_says_so() {
    let fake = FakeWorld::new();
    let daemon = Daemon::default();
    daemon.heard.borrow_mut().extend([Err("the daemon is restarting".to_owned()), ask("capture-1")]);
    let camera = Shots::default();
    let board = Subject::Home;

    let capturing = Box::pin(keep_capturing(&daemon, &camera, &board, async || None, fake.world.clock.as_ref(), fake.world.timers.as_ref()));
    let drive = Box::pin(async {
        while daemon.listens.borrow().is_empty() {
            tokio::task::yield_now().await;
        }
        for _ in 0..10 {
            tokio::task::yield_now().await;
        }
        assert_eq!(daemon.listens.borrow().len(), 1, "it listened again at once after a refusal");
        fake.clock.advance(RETRY);
        while daemon.listens.borrow().len() < 3 {
            tokio::task::yield_now().await;
        }
    });
    let ended = select(capturing, drive).await;

    assert!(matches!(ended, Either::Right(_)));
    assert!(camera.taken.borrow().is_empty(), "a pane off the window was pictured");
    assert_eq!(*daemon.answers.borrow(), [("capture-1".to_owned(), Err("the pane is not on the window".to_owned()))]);
}
