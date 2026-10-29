//! The context a tool or rule runs in, the host behind it, and the store it keeps state in.

use std::sync::Arc;

use serde::de::DeserializeOwned;
use serde_json::Value;
use tend_wire::next::{Answer, Ask, CheckId, GardenId, Hand, RegionId, RoleName, ScarfId, SettingId, View};
use tend_world::{Push, World};

use crate::{BoxFuture, Brief, MonitorSpec, ToolId, Verdict, Work};

/// Who a call or a run is for: whose hand, wearing which scarf, in which garden.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Caller {
    pub who: Hand,
    pub scarf: ScarfId,
    pub garden: GardenId,
}

/// Why a store refused a write.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreFault {
    /// The run the store was handed to was cancelled, or the daemon is shutting down: nothing more
    /// is written for it.
    Closed,
}

/// A tool's state, or a scarf's. A tool's store is shared by every scarf that picks the tool, so a
/// shared budget or pool needs no primitive of its own; no store reaches another's (KI-B).
pub trait Store: Send + Sync {
    fn get(&self, key: &str) -> Option<Value>;
    fn put(&self, key: &str, value: Value) -> Result<(), StoreFault>;
    fn remove(&self, key: &str) -> Result<(), StoreFault>;
    fn keys(&self) -> Vec<String>;
}

/// A setting's values: the person's choice, if any, and the declared default.
#[derive(Debug, Clone, PartialEq)]
pub struct SettingValue {
    pub chosen: Option<Value>,
    pub default: Value,
}

/// The daemon side of every `Cx`: the runtime in production, `testing::Garden` in tests. Each verb
/// is handed the `Cx` it was called from.
pub trait Host: Send + Sync {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer>;
    fn hand_off<'a>(&'a self, cx: &'a Cx, to: RoleName, work: Work) -> BoxFuture<'a, Answer>;
    fn start<'a>(&'a self, cx: &'a Cx, scarf: &'a ScarfId, brief: Brief) -> BoxFuture<'a, Answer>;
    fn ask<'a>(&'a self, cx: &'a Cx, ask: Ask) -> BoxFuture<'a, Answer>;
    fn draw<'a>(&'a self, cx: &'a Cx, region: RegionId, view: View) -> BoxFuture<'a, Answer>;
    fn monitor<'a>(&'a self, cx: &'a Cx, m: MonitorSpec) -> BoxFuture<'a, Answer>;
    fn push<'a>(&'a self, cx: &'a Cx, p: Push) -> BoxFuture<'a, Answer>;
    fn verdict<'a>(&'a self, cx: &'a Cx, check: &'a CheckId, v: Verdict) -> BoxFuture<'a, Answer>;
    /// The setting as this caller sees it; `None` when nothing declares it.
    fn setting(&self, cx: &Cx, id: &SettingId) -> Option<SettingValue>;
}

/// The context a tool or rule runs in. It has no cancellation signal to opt into: a cancelled run
/// is dropped where it waits, so it writes nothing after (KI-7).
#[derive(Clone)]
pub struct Cx {
    host: Arc<dyn Host>,
    caller: Caller,
    world: World,
    store: Arc<dyn Store>,
}

impl Cx {
    pub fn new(host: Arc<dyn Host>, caller: Caller, world: World, store: Arc<dyn Store>) -> Cx {
        Cx { host, caller, world, store }
    }

    /// The same caller and host over another store: the called tool's own, when a call reaches it.
    pub fn with_store(&self, store: Arc<dyn Store>) -> Cx {
        Cx { store, ..self.clone() }
    }

    pub fn caller(&self) -> &Caller {
        &self.caller
    }

    pub async fn call(&self, tool: &ToolId, input: Value) -> Answer {
        self.host.call(self, tool, input).await
    }

    pub async fn hand_off(&self, to: RoleName, work: Work) -> Answer {
        self.host.hand_off(self, to, work).await
    }

    pub async fn start(&self, scarf: &ScarfId, brief: Brief) -> Answer {
        self.host.start(self, scarf, brief).await
    }

    pub async fn ask(&self, ask: Ask) -> Answer {
        self.host.ask(self, ask).await
    }

    pub async fn draw(&self, region: RegionId, view: View) -> Answer {
        self.host.draw(self, region, view).await
    }

    /// The setting's value: the person's choice when it decodes as `T`, else the declared default.
    ///
    /// # Panics
    ///
    /// When nothing declares `id`, or its declared default does not decode as `T`: a tool that reads
    /// a setting it never declared, or as another type, has a bug its `testing::Garden` tests catch.
    pub fn setting<T: DeserializeOwned>(&self, id: &SettingId) -> T {
        let Some(value) = self.host.setting(self, id) else { panic!("nothing declares the setting {id}") };
        let chosen = value.chosen.and_then(|chosen| serde_json::from_value(chosen).ok());
        match chosen.map_or_else(|| serde_json::from_value(value.default), Ok) {
            Ok(decoded) => decoded,
            Err(error) => panic!("the setting {id} is declared as another type: {error}"),
        }
    }

    pub fn store(&self) -> &dyn Store {
        self.store.as_ref()
    }

    pub async fn monitor(&self, m: MonitorSpec) -> Answer {
        self.host.monitor(self, m).await
    }

    pub fn world(&self) -> &World {
        &self.world
    }

    /// Pushes the caller's worktree through the repository port: the only way a tool pushes.
    pub async fn push(&self, p: Push) -> Answer {
        self.host.push(self, p).await
    }

    /// Settles the check the gate waits on with a reviewer's verdict. A check nothing waits on is
    /// refused `Unknown`; one already settled, or given up on, `Gone`.
    pub async fn verdict(&self, check: &CheckId, v: Verdict) -> Answer {
        self.host.verdict(self, check, v).await
    }
}
