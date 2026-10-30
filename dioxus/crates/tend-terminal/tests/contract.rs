#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::panic::AssertUnwindSafe;

use futures::{FutureExt, StreamExt};
use tend_terminal::{Attach, BoxFuture, Bytes, Command, FakeTerminal, PaneFault, PaneId, PaneSpec, Size, Terminal, contract};
use tend_world::FakeWorld;

fn spec(name: &str) -> PaneSpec {
    PaneSpec { name: name.to_owned(), command: Command::new("/bin/zsh", "/work/hours") }
}

fn message(payload: Box<dyn std::any::Any + Send>) -> String {
    payload.downcast_ref::<String>().cloned().or_else(|| payload.downcast_ref::<&str>().map(|text| (*text).to_owned())).unwrap_or_default()
}

/// A host whose close leaves the pane running.
#[derive(Default)]
struct Lingering(FakeTerminal);

impl Terminal for Lingering {
    fn open(&self, spec: PaneSpec) -> BoxFuture<'_, Result<PaneId, PaneFault>> {
        self.0.open(spec)
    }

    fn attach(&self, pane: &PaneId) -> BoxFuture<'_, Result<Attach, PaneFault>> {
        self.0.attach(pane)
    }

    fn close(&self, _: &PaneId) -> BoxFuture<'_, Result<(), PaneFault>> {
        async { Ok(()) }.boxed()
    }
}

/// A host that answers a pane already gone `Gone`, where the port counts it closed.
#[derive(Default)]
struct Strict(FakeTerminal);

impl Terminal for Strict {
    fn open(&self, spec: PaneSpec) -> BoxFuture<'_, Result<PaneId, PaneFault>> {
        self.0.open(spec)
    }

    fn attach(&self, pane: &PaneId) -> BoxFuture<'_, Result<Attach, PaneFault>> {
        self.0.attach(pane)
    }

    fn close(&self, pane: &PaneId) -> BoxFuture<'_, Result<(), PaneFault>> {
        let pane = pane.clone();
        async move {
            self.0.attach(&pane).await?;
            self.0.close(&pane).await
        }
        .boxed()
    }
}

/// A host that opens a pane for any id it is asked to attach, as `attach --create` would.
#[derive(Default)]
struct Creating(FakeTerminal);

impl Terminal for Creating {
    fn open(&self, spec: PaneSpec) -> BoxFuture<'_, Result<PaneId, PaneFault>> {
        self.0.open(spec)
    }

    fn attach(&self, pane: &PaneId) -> BoxFuture<'_, Result<Attach, PaneFault>> {
        let pane = pane.clone();
        async move {
            match self.0.attach(&pane).await {
                Err(PaneFault::Gone(_)) => {
                    let created = self.0.open(spec(pane.as_str())).await?;
                    self.0.attach(&created).await
                }
                attached => attached,
            }
        }
        .boxed()
    }

    fn close(&self, pane: &PaneId) -> BoxFuture<'_, Result<(), PaneFault>> {
        self.0.close(pane)
    }
}

#[tokio::test]
async fn the_fake_terminal_passes_the_contract() {
    let w = FakeWorld::new();

    contract::terminal(&FakeTerminal::default(), &w.world).await;
}

#[tokio::test]
async fn the_contract_fails_a_host_whose_closed_pane_keeps_showing_once_the_world_clock_passes_the_wait() {
    let w = FakeWorld::new();
    let host = Lingering::default();
    let mut run = Box::pin(AssertUnwindSafe(contract::terminal(&host, &w.world)).catch_unwind());
    assert!(run.as_mut().now_or_never().is_none(), "the suite gave up before its wait ran out");

    w.clock.advance(contract::WAIT);

    let failed = run.now_or_never().expect("the suite still waits after its wait ran out").unwrap_err();
    assert!(message(failed).contains("a closed pane's screen did not end"));
}

#[tokio::test]
async fn the_contract_fails_a_host_that_attaches_a_pane_it_never_opened() {
    let w = FakeWorld::new();

    let failed = AssertUnwindSafe(contract::terminal(&Creating::default(), &w.world)).catch_unwind().await.unwrap_err();

    assert!(message(failed).contains("a closed pane could still be attached"));
}

#[tokio::test]
async fn the_contract_fails_a_host_that_cannot_close_an_open_pane() {
    let w = FakeWorld::new();
    let host = FakeTerminal::default();
    host.refuse_close("the host cannot be reached");

    let failed = AssertUnwindSafe(contract::terminal(&host, &w.world)).catch_unwind().await.unwrap_err();

    assert!(message(failed).contains("the host would not close an open pane"));
}

#[tokio::test]
async fn the_contract_fails_a_host_that_answers_a_pane_already_gone_as_gone() {
    let w = FakeWorld::new();

    let failed = AssertUnwindSafe(contract::terminal(&Strict::default(), &w.world)).catch_unwind().await.unwrap_err();

    assert!(message(failed).contains("closing a pane already closed"));
}

#[tokio::test]
async fn a_pane_the_host_could_not_close_stays_open_until_a_later_close() {
    let t = FakeTerminal::default();
    let pane = t.open(spec("hours")).await.unwrap();
    t.refuse_close("the host cannot be reached");

    assert_eq!(t.close(&pane).await, Err(PaneFault::Unavailable("the host cannot be reached".to_owned())));
    assert!(t.attach(&pane).await.is_ok(), "a pane the host could not close was closed");
    assert_eq!(t.close(&pane).await, Ok(()), "a refusal held past one close");
    assert!(matches!(t.attach(&pane).await, Err(PaneFault::Gone(_))));
}

#[tokio::test]
async fn what_a_pane_shows_reaches_every_attached_screen() {
    let t = FakeTerminal::default();
    let pane = t.open(spec("hours")).await.unwrap();
    let mut first = t.attach(&pane).await.unwrap();
    let mut second = t.attach(&pane).await.unwrap();

    t.show(&pane, Bytes::from_static(b"$ ")).unwrap();

    assert_eq!(first.screen.next().await, Some(Bytes::from_static(b"$ ")));
    assert_eq!(second.screen.next().await, Some(Bytes::from_static(b"$ ")));
}

#[tokio::test]
async fn a_pane_keeps_the_last_size_it_was_given() {
    let t = FakeTerminal::default();
    let pane = t.open(spec("hours")).await.unwrap();
    let mut attached = t.attach(&pane).await.unwrap();

    attached.keys.resize(Size { cols: 80, rows: 24 }).await.unwrap();
    attached.keys.resize(Size { cols: 120, rows: 40 }).await.unwrap();

    assert_eq!(t.size(&pane), Some(Size { cols: 120, rows: 40 }));
}

#[tokio::test]
async fn keys_to_a_closed_pane_are_refused() {
    let t = FakeTerminal::default();
    let pane = t.open(spec("hours")).await.unwrap();
    let mut attached = t.attach(&pane).await.unwrap();

    t.close(&pane).await.unwrap();

    assert_eq!(attached.keys.send(Bytes::from_static(b"ls\n")).await, Err(PaneFault::Gone(pane.clone())));
    assert_eq!(attached.keys.resize(Size { cols: 80, rows: 24 }).await, Err(PaneFault::Gone(pane)));
}

#[tokio::test]
async fn every_pane_opened_gets_its_own_id() {
    let t = FakeTerminal::default();

    let first = t.open(spec("hours")).await.unwrap();
    let second = t.open(spec("garden")).await.unwrap();

    assert_ne!(first, second);
    assert_eq!(t.opened(), vec![spec("hours"), spec("garden")]);
}
