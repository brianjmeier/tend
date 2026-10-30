//! Panes in memory. Each pane echoes the keys it takes to every screen attached to it, as a
//! terminal does, prints each size it is given as `<rows> <cols>`, as the contract's program does,
//! and shows what a test writes to it.

use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use futures::channel::mpsc;
use futures::future::ready;
use futures::{FutureExt, StreamExt};

use crate::{Attach, BoxFuture, Bytes, Keys, PaneFault, PaneId, PaneSpec, Size, Terminal};

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Default)]
struct Pane {
    screens: Vec<mpsc::UnboundedSender<Bytes>>,
    size: Option<Size>,
}

#[derive(Default)]
struct Panes {
    open: BTreeMap<PaneId, Pane>,
    opened: Vec<PaneSpec>,
    minted: u64,
    refused_closes: VecDeque<String>,
}

impl Panes {
    fn show(&mut self, pane: &PaneId, bytes: &Bytes) -> Result<(), PaneFault> {
        let open = self.open.get_mut(pane).ok_or_else(|| PaneFault::Gone(pane.clone()))?;
        open.screens.retain(|screen| screen.unbounded_send(bytes.clone()).is_ok());
        Ok(())
    }
}

#[derive(Default, Clone)]
pub struct FakeTerminal {
    panes: Arc<Mutex<Panes>>,
}

impl FakeTerminal {
    /// Every pane spec opened, in order.
    pub fn opened(&self) -> Vec<PaneSpec> {
        lock(&self.panes).opened.clone()
    }

    /// Writes `bytes` to every screen attached to `pane`, as its program would.
    pub fn show(&self, pane: &PaneId, bytes: Bytes) -> Result<(), PaneFault> {
        lock(&self.panes).show(pane, &bytes)
    }

    /// The next close answers `Unavailable(why)` and leaves its pane open, as a host that cannot be
    /// reached does.
    pub fn refuse_close(&self, why: impl Into<String>) {
        lock(&self.panes).refused_closes.push_back(why.into());
    }

    /// The size the pane was last given, if any.
    pub fn size(&self, pane: &PaneId) -> Option<Size> {
        lock(&self.panes).open.get(pane).and_then(|open| open.size)
    }

    fn attached(&self, pane: &PaneId) -> Result<Attach, PaneFault> {
        let (screen, shown) = mpsc::unbounded();
        let mut panes = lock(&self.panes);
        let open = panes.open.get_mut(pane).ok_or_else(|| PaneFault::Gone(pane.clone()))?;
        open.screens.push(screen);
        Ok(Attach { screen: shown.boxed(), keys: Box::new(FakeKeys { pane: pane.clone(), panes: self.panes.clone() }) })
    }
}

impl Terminal for FakeTerminal {
    fn open(&self, spec: PaneSpec) -> BoxFuture<'_, Result<PaneId, PaneFault>> {
        let mut panes = lock(&self.panes);
        panes.minted += 1;
        let id = PaneId::parse(format!("pane-{}", panes.minted)).map_err(|error| PaneFault::Unavailable(error.to_string()));
        if let Ok(id) = &id {
            panes.open.insert(id.clone(), Pane::default());
            panes.opened.push(spec);
        }
        ready(id).boxed()
    }

    fn attach(&self, pane: &PaneId) -> BoxFuture<'_, Result<Attach, PaneFault>> {
        ready(self.attached(pane)).boxed()
    }

    fn close(&self, pane: &PaneId) -> BoxFuture<'_, Result<(), PaneFault>> {
        let mut panes = lock(&self.panes);
        let closed = match panes.refused_closes.pop_front() {
            Some(why) => Err(PaneFault::Unavailable(why)),
            None => {
                panes.open.remove(pane);
                Ok(())
            }
        };
        ready(closed).boxed()
    }
}

struct FakeKeys {
    pane: PaneId,
    panes: Arc<Mutex<Panes>>,
}

impl Keys for FakeKeys {
    fn send(&mut self, bytes: Bytes) -> BoxFuture<'_, Result<(), PaneFault>> {
        ready(lock(&self.panes).show(&self.pane, &bytes)).boxed()
    }

    fn resize(&mut self, size: Size) -> BoxFuture<'_, Result<(), PaneFault>> {
        let mut panes = lock(&self.panes);
        if let Some(open) = panes.open.get_mut(&self.pane) {
            open.size = Some(size);
        }
        ready(panes.show(&self.pane, &Bytes::from(format!("{} {}\n", size.rows, size.cols)))).boxed()
    }
}
