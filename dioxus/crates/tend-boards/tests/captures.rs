//! A board drawn as an image by the app showing it (D21).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use futures::future::join;
use tend_boards::captures::{ANSWER_WITHIN, BETWEEN_LISTENS, Captures, LISTEN_FOR};
use tend_boards::{BoardView, Png, Renderer};
use tend_wire::next::{At, SessionId, Subject};
use tend_world::{ManualClock, SeqIds};

fn board(callsign: &str) -> Subject {
    Subject::Agent(SessionId::parse(format!("s-{callsign}")).unwrap())
}

fn captures() -> (Arc<Captures>, ManualClock) {
    let clock = ManualClock::starting_at(At::constant(1_767_603_600, 0));
    (Arc::new(Captures::new(Arc::new(clock.clone()), Arc::new(clock.clone()), Arc::new(SeqIds::default()))), clock)
}

fn empty() -> BoardView {
    BoardView { drawn: Vec::new(), pages: Vec::new() }
}

// traces: D21 keep "An agent reads a board as an image only as an app showing it draws it"
#[tokio::test]
async fn a_board_the_app_shows_is_drawn_as_the_capture_the_app_answers_with() {
    let (captures, _clock) = captures();
    let shown = board("calm-otter");
    let app = {
        let (captures, shown) = (captures.clone(), shown.clone());
        async move {
            let ask = captures.listen(&shown).await.expect("the app heard no ask");
            captures.answer(&ask.ask, Ok(Png(b"pixels".to_vec()))).unwrap();
        }
    };
    let listening = async {
        tokio::task::yield_now().await;
        captures.render(&shown, &empty()).await
    };

    let ((), drawn) = join(app, listening).await;

    assert_eq!(drawn, Ok(Png(b"pixels".to_vec())));
}

#[tokio::test]
async fn a_board_no_app_shows_is_refused_in_words_at_once() {
    let (captures, _clock) = captures();

    let drawn = captures.render(&board("calm-otter"), &empty()).now_or_never().expect("it waited for an app nobody runs");

    assert_eq!(drawn, Err("no Tend app shows this board now; open it in the app and read it again".to_owned()));
}

#[tokio::test]
async fn an_app_between_two_listens_still_shows_its_board_and_takes_the_ask_on_its_next_listen() {
    let (captures, clock) = captures();
    let shown = board("calm-otter");
    let lapse = async {
        tokio::task::yield_now().await;
        clock.advance(LISTEN_FOR);
    };
    let (first, ()) = join(captures.listen(&shown), lapse).await;
    assert_eq!(first, None, "a listen past its time heard an ask");

    let view = empty();
    let render = captures.render(&shown, &view);
    let app = async {
        let ask = captures.listen(&shown).await.expect("the next listen heard no ask");
        captures.answer(&ask.ask, Ok(Png(b"later".to_vec()))).unwrap();
    };
    let (drawn, ()) = join(render, app).await;

    assert_eq!(drawn, Ok(Png(b"later".to_vec())));
    clock.advance(BETWEEN_LISTENS + Duration::from_secs(1));
    assert!(captures.render(&shown, &empty()).now_or_never().expect("it waited").is_err(), "an app gone past the gap still shows the board");
}

#[tokio::test]
async fn an_app_that_never_answers_is_given_up_on_and_its_late_answer_is_refused() {
    let (captures, clock) = captures();
    let shown = board("calm-otter");
    let asked = async {
        let ask = captures.listen(&shown).await.expect("no ask");
        tokio::task::yield_now().await;
        clock.advance(ANSWER_WITHIN);
        ask
    };
    let render = async {
        tokio::task::yield_now().await;
        captures.render(&shown, &empty()).await
    };

    let (ask, drawn) = join(asked, render).await;

    assert_eq!(drawn, Err(format!("the app showing this board took no capture within {} seconds", ANSWER_WITHIN.as_secs())));
    assert!(captures.answer(&ask.ask, Ok(Png(b"late".to_vec()))).is_err());
}

#[tokio::test]
async fn an_ask_reaches_only_the_apps_on_its_own_board() {
    let (captures, clock) = captures();
    let (shown, other) = (board("calm-otter"), board("bold-finch"));
    let app = async {
        let ask = captures.listen(&shown).await.expect("no ask");
        captures.answer(&ask.ask, Ok(Png(b"mine".to_vec()))).unwrap();
    };
    let render = async {
        tokio::task::yield_now().await;
        let drawn = captures.render(&shown, &empty()).await;
        clock.advance(LISTEN_FOR);
        drawn
    };

    let (elsewhere, ((), drawn)) = join(captures.listen(&other), join(app, render)).await;

    assert_eq!(drawn, Ok(Png(b"mine".to_vec())));
    assert_eq!(elsewhere, None, "another board's app heard the ask");
}

#[tokio::test]
async fn a_pane_that_could_take_no_picture_says_why_at_once() {
    let (captures, _clock) = captures();
    let shown = board("calm-otter");
    let app = async {
        let ask = captures.listen(&shown).await.expect("no ask");
        captures.answer(&ask.ask, Err("the pane is not on the window".to_owned())).unwrap();
    };
    let render = async {
        tokio::task::yield_now().await;
        captures.render(&shown, &empty()).await
    };

    let ((), drawn) = join(app, render).await;

    assert_eq!(drawn, Err("the app showing this board took no capture: the pane is not on the window".to_owned()));
}
