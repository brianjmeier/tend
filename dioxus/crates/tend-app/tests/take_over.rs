//! Take over (A17): a session's terminal in the chat region, over a fake attachment.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::rc::Rc;

use common::{render, render_in};
use futures::StreamExt;
use futures::channel::mpsc;
use futures::executor::block_on;
use tend_app::catalog::Show;
use tend_app::catalog::ShowProps;
use tend_app::catalog::conversation::composer::{Call, ComposerPorts, Turns, draft_store};
use tend_app::catalog::terminal::{Attached, Attaches, Input, Taking, Terminal, TerminalProps, sending_size, take_over};
use tend_view::{BoardPath, Data, SessionId, View};
use tend_wire::next::Conversation;
use tend_world::FakeWorld;

fn session() -> SessionId {
    "s-bold-finch".parse().unwrap()
}

/// A daemon's attachment: the screen it sends, or its refusal; it keeps what the app typed.
struct Pane {
    screen: Vec<&'static [u8]>,
    refusal: Option<&'static str>,
    typed: RefCell<Option<mpsc::UnboundedReceiver<Input>>>,
}

impl Pane {
    fn showing(screen: Vec<&'static [u8]>) -> Pane {
        Pane { screen, refusal: None, typed: RefCell::new(None) }
    }

    fn refusing(why: &'static str) -> Pane {
        Pane { screen: Vec::new(), refusal: Some(why), typed: RefCell::new(None) }
    }

    /// Everything the app sent, until it let the attachment go.
    fn typed(&self) -> Vec<Input> {
        block_on(self.typed.borrow_mut().take().unwrap().collect())
    }
}

impl Attaches for Pane {
    fn attach<'a>(&'a self, _session: &'a SessionId) -> Call<'a, Attached> {
        Box::pin(async move {
            if let Some(why) = self.refusal {
                return Err(why.to_owned());
            }
            let (input, typed) = mpsc::unbounded();
            *self.typed.borrow_mut() = Some(typed);
            let chunks: Vec<Vec<u8>> = self.screen.iter().map(|bytes| bytes.to_vec()).collect();
            let screen = futures::stream::iter(chunks).boxed_local();
            Ok(Attached { screen, input })
        })
    }
}

fn run(pane: &Pane) -> (Vec<Taking>, Vec<Vec<u8>>) {
    let mut states = Vec::new();
    let mut shown = Vec::new();
    block_on(take_over(pane, &session(), &mut |now| states.push(now), async |bytes| shown.push(bytes)));
    (states, shown)
}

#[test]
fn the_terminal_shows_what_the_session_prints_in_order_and_says_so_when_it_ends() {
    let pane = Pane::showing(vec![b"$ cargo test\r\n", b"ok\r\n"]);

    let (states, shown) = run(&pane);

    assert_eq!(shown, [b"$ cargo test\r\n".to_vec(), b"ok\r\n".to_vec()]);
    assert!(matches!(states.as_slice(), [Taking::Attached(_), Taking::Ended]), "{states:?}");
}

#[test]
fn a_refused_attachment_shows_the_daemons_words_and_nothing_on_screen() {
    let pane = Pane::refusing("s-bold-finch has no terminal to attach to");

    let (states, shown) = run(&pane);

    assert!(shown.is_empty());
    assert!(matches!(states.as_slice(), [Taking::Refused(why)] if why == "s-bold-finch has no terminal to attach to"), "{states:?}");
}

#[test]
fn keys_and_resizes_reach_the_session_in_the_order_they_were_made_and_leaving_lets_it_go() {
    let pane = Pane::showing(Vec::new());
    let (states, _) = run(&pane);
    let Some(Taking::Attached(keys)) = states.first().cloned() else { panic!("{states:?}") };

    assert!(keys.send(Input::Resize { cols: 120, rows: 40 }));
    assert!(keys.send(Input::Keys(b"ls\r".to_vec())));
    drop(states);
    drop(keys);

    assert_eq!(pane.typed(), [Input::Resize { cols: 120, rows: 40 }, Input::Keys(b"ls\r".to_vec())]);
}

#[test]
fn a_resize_made_while_attaching_reaches_the_session_once_attached() {
    let pane = Pane::showing(Vec::new());
    let mut states = Vec::new();

    let mut set = sending_size(|| Some((100, 30)), |now| states.push(now));
    block_on(take_over(&pane, &session(), &mut set, async |_| {}));
    drop(set);
    let Some(Taking::Attached(keys)) = states.first().cloned() else { panic!("{states:?}") };
    keys.send(Input::Keys(b"ls\r".to_vec()));
    drop(states);
    drop(keys);

    assert_eq!(pane.typed(), [Input::Resize { cols: 100, rows: 30 }, Input::Keys(b"ls\r".to_vec())]);
}

/// A daemon that takes no turns: the chat region is drawn, never spoken into.
struct Silent;

impl Turns for Silent {
    fn prompt<'a>(&'a self, _: &'a SessionId, _: &'a str) -> Call<'a, ()> {
        Box::pin(async { Err("not in this test".to_owned()) })
    }
    fn steer<'a>(&'a self, _: &'a SessionId, _: &'a str) -> Call<'a, ()> {
        Box::pin(async { Err("not in this test".to_owned()) })
    }
    fn stop<'a>(&'a self, _: &'a SessionId) -> Call<'a, Vec<String>> {
        Box::pin(async { Err("not in this test".to_owned()) })
    }
}

#[test]
fn the_chat_region_leaves_take_over_to_state_and_shows_its_conversation() {
    let world = FakeWorld::new().world;
    let ports = ComposerPorts {
        turns: Rc::new(Silent),
        drafts: draft_store(world.files.clone(), "/app/drafts".into()),
        clock: world.clock.clone(),
        timers: world.timers.clone(),
    };
    let view = View::Conversation(Conversation { session: session() });
    let page = render_in(Show, ShowProps { view }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(ports.clone()));

    let presses: Vec<String> = page.tagged("button").into_iter().map(|button| button.words()).collect();
    assert!(!presses.contains(&"Take over".to_owned()), "{presses:?}");
    assert!(page.with("data-terminal").is_empty());
}

#[test]
fn a_terminal_with_no_way_to_attach_says_so() {
    let page = render(Terminal, TerminalProps { session: session() }, BoardPath::home());

    assert_eq!(page.with("data-terminal")[0].words(), "This terminal is not reachable from here");
}

#[test]
fn a_terminal_attaching_says_it_opens() {
    let pane: Rc<dyn Attaches> = Rc::new(Pane::showing(Vec::new()));
    let page = render_in(Terminal, TerminalProps { session: session() }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(pane));

    let words = page.with("data-terminal")[0].words();
    assert!(words.starts_with("Opening the terminal"), "{words}");
}
