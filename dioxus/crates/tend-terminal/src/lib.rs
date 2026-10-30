//! The terminal host port: a pane a session's program runs in, which the app attaches to. `contract`
//! is the suite every adapter passes; `FakeTerminal` is the fake.

pub mod contract;
mod fake;

use futures::stream::BoxStream;
pub use tend_world::{BoxFuture, Bytes, Command, World};

pub use fake::FakeTerminal;

tend_wire::ids! {
    /// A pane a terminal host opened.
    PaneId,
}

pub trait Terminal: Send + Sync {
    fn open(&self, spec: PaneSpec) -> BoxFuture<'_, Result<PaneId, PaneFault>>;
    fn attach(&self, pane: &PaneId) -> BoxFuture<'_, Result<Attach, PaneFault>>;
    /// Ends the pane and its program: `Ok` once it is gone, as is a pane already gone (closed, or
    /// never opened); `Unavailable` when the host cannot be reached, and the pane may still run.
    fn close(&self, pane: &PaneId) -> BoxFuture<'_, Result<(), PaneFault>>;
}

/// A pane to open: its name as the host shows it, and the program it runs, in the command's folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PaneSpec {
    pub name: String,
    pub command: Command,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PaneFault {
    /// No pane by that id: it was closed, or never opened.
    Gone(PaneId),
    /// The terminal host cannot be reached; the words say why.
    Unavailable(String),
}

/// A pane, attached: what it shows, until it closes, and the keys it takes.
pub struct Attach {
    pub screen: BoxStream<'static, Bytes>,
    pub keys: Box<dyn Keys>,
}

pub trait Keys: Send {
    fn send(&mut self, bytes: Bytes) -> BoxFuture<'_, Result<(), PaneFault>>;
    fn resize(&mut self, size: Size) -> BoxFuture<'_, Result<(), PaneFault>>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    pub cols: u16,
    pub rows: u16,
}
