//! K5's edge tests on C6's terminal port: what P5 (zellij) needs from it. P5 lives outside this
//! crate, so a terminal here wraps `FakeTerminal` the way P5 wraps zellij, and the contract must pass
//! the faithful one and fail the bent ones.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::panic::AssertUnwindSafe;
use std::path::PathBuf;

use futures::{FutureExt, StreamExt};
use tend_terminal::{Attach, BoxFuture, Bytes, Command, FakeTerminal, Keys, PaneFault, PaneId, PaneSpec, Size, Terminal};
use tend_world::FakeWorld;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Bend {
    None,
    /// Closing leaves the pane open.
    CloseKeepsThePane,
    /// Keys answer Ok and never reach the pane.
    KeysGoNowhere,
    /// A size answers Ok and never reaches the pane.
    SizeGoesNowhere,
}

struct Host {
    inner: FakeTerminal,
    bend: Bend,
}

/// The pane's own keys, with what is sent or what is sized dropped on the way.
struct Leaky {
    keys: Box<dyn Keys>,
    send: bool,
    size: bool,
}

impl Keys for Leaky {
    fn send(&mut self, bytes: Bytes) -> BoxFuture<'_, Result<(), PaneFault>> {
        if self.send { self.keys.send(bytes) } else { futures::future::ready(Ok(())).boxed() }
    }

    fn resize(&mut self, size: Size) -> BoxFuture<'_, Result<(), PaneFault>> {
        if self.size { self.keys.resize(size) } else { futures::future::ready(Ok(())).boxed() }
    }
}

impl Terminal for Host {
    fn open(&self, spec: PaneSpec) -> BoxFuture<'_, Result<PaneId, PaneFault>> {
        self.inner.open(spec)
    }

    fn attach(&self, pane: &PaneId) -> BoxFuture<'_, Result<Attach, PaneFault>> {
        let pane = pane.clone();
        async move {
            let attach = self.inner.attach(&pane).await?;
            let keys = Leaky { keys: attach.keys, send: self.bend != Bend::KeysGoNowhere, size: self.bend != Bend::SizeGoesNowhere };
            Ok(Attach { screen: attach.screen, keys: Box::new(keys) })
        }
        .boxed()
    }

    fn close(&self, pane: &PaneId) -> BoxFuture<'_, Result<(), PaneFault>> {
        if self.bend == Bend::CloseKeepsThePane { futures::future::ready(Ok(())).boxed() } else { self.inner.close(pane) }
    }
}

/// Runs the contract on the world's clock: each time it waits, the clock passes its wait.
async fn contract_fails(bend: Bend) -> bool {
    let w = FakeWorld::new();
    let host = Host { inner: FakeTerminal::default(), bend };
    let mut run = Box::pin(AssertUnwindSafe(tend_terminal::contract::terminal(&host, &w.world)).catch_unwind());
    for _ in 0..3 {
        if let Some(outcome) = run.as_mut().now_or_never() {
            return outcome.is_err();
        }
        w.clock.advance(tend_terminal::contract::WAIT);
    }
    panic!("the contract still waits after three of its waits ran out");
}

#[tokio::test]
async fn a_terminal_whose_sizes_never_reach_the_pane_fails_the_contract() {
    assert!(contract_fails(Bend::SizeGoesNowhere).await, "the contract checks only that a resize answers Ok");
}

#[tokio::test]
async fn a_terminal_outside_the_crate_that_delegates_faithfully_passes_the_contract() {
    assert!(!contract_fails(Bend::None).await);
}

#[tokio::test]
async fn a_terminal_whose_close_leaves_the_pane_fails_the_contract() {
    assert!(contract_fails(Bend::CloseKeepsThePane).await);
}

#[tokio::test]
async fn a_terminal_whose_keys_never_reach_the_pane_fails_the_contract() {
    assert!(contract_fails(Bend::KeysGoNowhere).await);
}

fn spec() -> PaneSpec {
    PaneSpec { name: "brisk-otter".into(), command: Command::new("/usr/bin/env", PathBuf::from("/work/session")) }
}

#[tokio::test]
async fn a_closed_pane_ends_its_screen_and_is_gone_to_every_later_call() {
    let terminal = FakeTerminal::default();
    let pane = terminal.open(spec()).await.unwrap();
    let Attach { mut screen, .. } = terminal.attach(&pane).await.unwrap();
    terminal.close(&pane).await.unwrap();
    assert_eq!(screen.next().await, None, "a closed pane's screen runs on");
    assert!(matches!(terminal.attach(&pane).await, Err(PaneFault::Gone(gone)) if gone == pane));
    assert!(matches!(terminal.show(&pane, Bytes::from_static(b"x")), Err(PaneFault::Gone(_))));
}

#[tokio::test]
async fn keys_sent_after_the_pane_closes_answer_gone() {
    let terminal = FakeTerminal::default();
    let pane = terminal.open(spec()).await.unwrap();
    let Attach { mut keys, .. } = terminal.attach(&pane).await.unwrap();
    terminal.close(&pane).await.unwrap();
    assert!(matches!(keys.send(Bytes::from_static(b"q")).await, Err(PaneFault::Gone(_))));
    assert!(matches!(keys.resize(Size { cols: 80, rows: 24 }).await, Err(PaneFault::Gone(_))));
}

#[tokio::test]
async fn a_resize_reaches_the_pane() {
    let terminal = FakeTerminal::default();
    let pane = terminal.open(spec()).await.unwrap();
    let Attach { mut keys, .. } = terminal.attach(&pane).await.unwrap();
    keys.resize(Size { cols: 132, rows: 40 }).await.unwrap();
    assert_eq!(terminal.size(&pane), Some(Size { cols: 132, rows: 40 }));
    assert_eq!(terminal.opened(), vec![spec()]);
}
