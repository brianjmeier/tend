//! The suite every `Terminal` adapter passes, against `FakeTerminal` and against the real host. It
//! panics, naming the clause, on the first one an adapter breaks.

use std::time::Duration;

use futures::StreamExt;
use futures::future::{Either, select};

use crate::{Bytes, Command, PaneFault, PaneSpec, Size, Terminal, World};

/// How long the suite waits for a pane to show something before it fails the adapter.
pub const WAIT: Duration = Duration::from_secs(30);

const MARK: &str = "tend-contract";

/// A pane runs its program, shows the keys it is sent, takes a size, and once closed ends every
/// attached screen and can no longer be attached; a pane never opened cannot be attached either.
pub async fn terminal(t: &dyn Terminal, w: &World) {
    let spec = PaneSpec { name: "contract".to_owned(), command: Command::new("/bin/cat", "/tmp") };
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
    let mut shown = String::new();
    while !shown.contains(MARK) {
        let deadline = w.timers.sleep_until(w.clock.now() + WAIT);
        match select(attached.screen.next(), deadline).await {
            Either::Left((Some(bytes), _)) => shown.push_str(&String::from_utf8_lossy(&bytes)),
            Either::Left((None, _)) => panic!("the screen ended while the pane was open"),
            Either::Right(_) => panic!("the pane did not show the keys it was sent within {} s", WAIT.as_secs()),
        }
    }
    if let Err(fault) = attached.keys.resize(Size { cols: 80, rows: 24 }).await {
        panic!("an attached pane refused a size: {fault:?}");
    }

    t.close(&pane).await;
    let deadline = w.timers.sleep_until(w.clock.now() + WAIT);
    let mut rest = attached.screen.by_ref().filter(|_| futures::future::ready(false));
    let ended = matches!(select(rest.next(), deadline).await, Either::Left((None, _)));
    assert!(ended, "a closed pane's screen did not end");
    assert!(matches!(t.attach(&pane).await, Err(PaneFault::Gone(_))), "a closed pane could still be attached");
    let never = crate::PaneId::parse("never-opened").unwrap_or_else(|error| panic!("{error}"));
    assert!(matches!(t.attach(&never).await, Err(PaneFault::Gone(_))), "a pane never opened could be attached");
}
