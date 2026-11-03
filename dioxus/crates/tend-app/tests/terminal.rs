//! A session's terminal (A17), over a fake attachment.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::rc::Rc;

use common::{render, render_in};
use futures::StreamExt;
use futures::channel::mpsc;
use futures::executor::block_on;
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::terminal::{Attached, Attaches, Attachment, Input, Terminal, TerminalProps, attach_and_show, sending_size};
use tend_view::{BoardPath, Data, SessionId};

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

fn run(pane: &Pane) -> (Vec<Attachment>, Vec<Vec<u8>>) {
    let mut states = Vec::new();
    let mut shown = Vec::new();
    block_on(attach_and_show(pane, &session(), &mut |now| states.push(now), async |bytes| shown.push(bytes)));
    (states, shown)
}

#[test]
fn the_terminal_shows_what_the_session_prints_in_order_and_says_so_when_it_ends() {
    let pane = Pane::showing(vec![b"$ cargo test\r\n", b"ok\r\n"]);

    let (states, shown) = run(&pane);

    assert_eq!(shown, [b"$ cargo test\r\n".to_vec(), b"ok\r\n".to_vec()]);
    assert!(matches!(states.as_slice(), [Attachment::Attached(_), Attachment::Ended]), "{states:?}");
}

#[test]
fn a_refused_attachment_shows_the_daemons_words_and_nothing_on_screen() {
    let pane = Pane::refusing("s-bold-finch has no terminal to attach to");

    let (states, shown) = run(&pane);

    assert!(shown.is_empty());
    assert!(matches!(states.as_slice(), [Attachment::Refused(why)] if why == "s-bold-finch has no terminal to attach to"), "{states:?}");
}

#[test]
fn keys_and_resizes_reach_the_session_in_the_order_they_were_made_and_leaving_lets_it_go() {
    let pane = Pane::showing(Vec::new());
    let (states, _) = run(&pane);
    let Some(Attachment::Attached(keys)) = states.first().cloned() else { panic!("{states:?}") };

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
    block_on(attach_and_show(&pane, &session(), &mut set, async |_| {}));
    drop(set);
    let Some(Attachment::Attached(keys)) = states.first().cloned() else { panic!("{states:?}") };
    keys.send(Input::Keys(b"ls\r".to_vec()));
    drop(states);
    drop(keys);

    assert_eq!(pane.typed(), [Input::Resize { cols: 100, rows: 30 }, Input::Keys(b"ls\r".to_vec())]);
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
