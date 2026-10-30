//! The suite every `Terminal` adapter passes, against `FakeTerminal` and against the real host. It
//! panics, naming the clause, on the first one an adapter breaks.

use std::time::Duration;

use futures::future::{Either, select};
use futures::{Stream, StreamExt};

use crate::{Bytes, Command, PaneFault, PaneSpec, Size, Terminal, World};

/// How long the suite waits for a pane to show something before it fails the adapter.
pub const WAIT: Duration = Duration::from_secs(30);

const MARK: &str = "tend-contract";

/// An odd size, so giving it changes whatever size the pane opened at and its program hears it.
const SIZE: Size = Size { cols: 97, rows: 31 };

/// The pane's program: the terminal echoes the keys it takes, and each new size makes it print
/// `<rows> <cols>`, as `stty size` does.
fn program() -> Command {
    Command::new("/bin/sh", "/tmp").args(["-c", "trap 'stty size' WINCH; while :; do sleep 1; done"])
}

/// Reads the screen until it shows `text`, failing the adapter once `WAIT` passes on `w`'s clock.
async fn shows(screen: &mut (impl Stream<Item = Bytes> + Unpin), text: &str, w: &World, what: &str) {
    let mut shown = String::new();
    while !shown.contains(text) {
        let deadline = w.timers.sleep_until(w.clock.now() + WAIT);
        match select(screen.next(), deadline).await {
            Either::Left((Some(bytes), _)) => shown.push_str(&String::from_utf8_lossy(&bytes)),
            Either::Left((None, _)) => panic!("the screen ended while the pane was open"),
            Either::Right(_) => panic!("the pane did not show {what} within {} s", WAIT.as_secs()),
        }
    }
}

/// A pane runs its program, shows the keys it is sent, passes each size it is given to its
/// program, and once closed ends every attached screen and can no longer be attached; a pane never
/// opened cannot be attached either. Closing a pane answers `Ok`, and so does closing one already
/// gone, closed or never opened.
pub async fn terminal(t: &dyn Terminal, w: &World) {
    let spec = PaneSpec { name: "contract".to_owned(), command: program() };
    let pane = match t.open(spec).await {
        Ok(pane) => pane,
        Err(fault) => panic!("the host would not open a pane: {fault:?}"),
    };
    let mut attached = match t.attach(&pane).await {
        Ok(attached) => attached,
        Err(fault) => panic!("an open pane could not be attached: {fault:?}"),
    };
    if let Err(fault) = attached.keys.send(Bytes::from(format!("{MARK}\n"))).await {
        panic!("an attached pane refused keys: {fault:?}");
    }
    shows(&mut attached.screen, MARK, w, "the keys it was sent").await;
    if let Err(fault) = attached.keys.resize(SIZE).await {
        panic!("an attached pane refused a size: {fault:?}");
    }
    shows(&mut attached.screen, &format!("{} {}", SIZE.rows, SIZE.cols), w, "the size it was given").await;

    if let Err(fault) = t.close(&pane).await {
        panic!("the host would not close an open pane: {fault:?}");
    }
    let deadline = w.timers.sleep_until(w.clock.now() + WAIT);
    let mut rest = attached.screen.by_ref().filter(|_| futures::future::ready(false));
    let ended = matches!(select(rest.next(), deadline).await, Either::Left((None, _)));
    assert!(ended, "a closed pane's screen did not end");
    assert!(matches!(t.attach(&pane).await, Err(PaneFault::Gone(_))), "a closed pane could still be attached");
    assert_eq!(t.close(&pane).await, Ok(()), "closing a pane already closed did not answer that it is gone");
    let never = crate::PaneId::parse("never-opened").unwrap_or_else(|error| panic!("{error}"));
    assert!(matches!(t.attach(&never).await, Err(PaneFault::Gone(_))), "a pane never opened could be attached");
    assert_eq!(t.close(&never).await, Ok(()), "closing a pane never opened did not answer that it is gone");
}
