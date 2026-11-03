//! The stores: each toolset's and each scarf's in a garden, over the state document. A store reads
//! what the last daemon kept when it is first asked for, and answers from memory after that; each
//! key is one part, so a write touches only what changed. Writes land together within `LANDS_WITHIN`,
//! and a run does not answer before what it wrote has landed.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tend_sdk::{GardenId, ScarfId, Store, StoreFault, ToolsetId, World};
use tend_state::{Change, CommitFault, Doc, Key, Writer};

use crate::runs::lock;

/// How long a write outside a run's end waits, so a burst of them is one state write.
const LANDS_WITHIN: Duration = Duration::from_millis(200);

/// Where the state document keeps the stores, each under its scope.
const FOLDER: &str = "stores";

/// One key of a store, as its part holds it; the part is named by the key's hash, as a store's keys
/// are any text.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    key: String,
    value: Value,
}

/// Every store of this daemon.
pub(crate) struct Stores {
    writer: Arc<Writer>,
    world: World,
    open: Mutex<BTreeMap<String, Arc<KeptStore>>>,
}

impl Stores {
    pub(crate) fn new(writer: Arc<Writer>, world: World) -> Stores {
        Stores { writer, world, open: Mutex::default() }
    }

    fn store(&self, scope: String) -> Arc<KeptStore> {
        lock(&self.open).entry(scope.clone()).or_insert_with(|| KeptStore::open(scope, self.writer.clone(), self.world.clone())).clone()
    }

    pub(crate) fn of_scarf(&self, garden: &GardenId, scarf: &ScarfId) -> Arc<KeptStore> {
        self.store(format!("{FOLDER}/scarf/{garden}/{scarf}"))
    }

    pub(crate) fn of_judging(&self, scarf: &ScarfId) -> Arc<KeptStore> {
        self.store(format!("{FOLDER}/judging/{scarf}"))
    }

    pub(crate) fn of_toolset(&self, toolset: &ToolsetId) -> Arc<KeptStore> {
        self.store(format!("{FOLDER}/toolset/{toolset}"))
    }
}

#[derive(Default)]
struct Held {
    values: BTreeMap<String, Value>,
    /// The keys changed since they last landed.
    changed: BTreeSet<String>,
}

pub(crate) struct KeptStore {
    scope: String,
    writer: Arc<Writer>,
    world: World,
    held: Mutex<Held>,
    landing: AtomicBool,
    this: Weak<KeptStore>,
}

fn read(doc: &Doc, scope: &str) -> BTreeMap<String, Value> {
    doc.keys(scope)
        .filter_map(|part| match doc.get::<Entry>(part) {
            Ok(entry) => entry.map(|entry| (entry.key.clone(), entry.value.clone())),
            Err(error) => {
                tracing::warn!(%part, %error, "a store's kept value does not read");
                None
            }
        })
        .collect()
}

impl KeptStore {
    fn open(scope: String, writer: Arc<Writer>, world: World) -> Arc<KeptStore> {
        let values = read(&writer.watch().borrow(), &scope);
        Arc::new_cyclic(|this| KeptStore {
            scope,
            writer,
            world,
            held: Mutex::new(Held { values, changed: BTreeSet::new() }),
            landing: AtomicBool::new(false),
            this: this.clone(),
        })
    }

    fn part(&self, key: &str) -> Result<Key, tend_state::KeyError> {
        let name: String = Sha256::digest(key.as_bytes()).iter().map(|byte| format!("{byte:02x}")).collect();
        Key::parse(&format!("{}/{name}", self.scope))
    }

    /// Writes what changed. One that does not land stays changed, for the next to try again.
    ///
    /// # Errors
    /// The commit that did not land.
    pub(crate) async fn land(&self) -> Result<(), CommitFault> {
        if lock(&self.held).changed.is_empty() {
            return Ok(());
        }
        let mut taken = BTreeSet::new();
        let landed = self
            .writer
            .commit(|doc| {
                let mut held = lock(&self.held);
                taken = std::mem::take(&mut held.changed);
                for key in &taken {
                    let Ok(part) = self.part(key) else {
                        tracing::warn!(scope = self.scope, key, "a store's key names no part, so it is not kept");
                        continue;
                    };
                    match held.values.get(key) {
                        Some(value) => {
                            if let Err(error) = doc.put(part, Entry { key: key.clone(), value: value.clone() }) {
                                tracing::warn!(scope = self.scope, key, %error, "a store's value could not be written");
                            }
                        }
                        None => doc.remove(&part),
                    }
                }
                Change::Write
            })
            .await;
        if landed.is_err() {
            lock(&self.held).changed.extend(taken);
        }
        landed.map(drop)
    }

    /// Lands what just changed within `LANDS_WITHIN`, for a context outside any run, whose end nothing
    /// awaits; a run's end lands it sooner.
    fn land_soon(&self) {
        let Some(this) = self.this.upgrade() else { return };
        let Ok(runtime) = tokio::runtime::Handle::try_current() else { return };
        if self.landing.swap(true, Ordering::AcqRel) {
            return;
        }
        runtime.spawn(async move {
            this.world.timers.sleep_until(this.world.clock.now() + LANDS_WITHIN).await;
            this.landing.store(false, Ordering::Release);
            if let Err(fault) = this.land().await {
                tracing::warn!(scope = this.scope, %fault, "a store's writes were not kept");
            }
        });
    }
}

impl Store for KeptStore {
    fn get(&self, key: &str) -> Option<Value> {
        lock(&self.held).values.get(key).cloned()
    }

    fn put(&self, key: &str, value: Value) -> Result<(), StoreFault> {
        {
            let mut held = lock(&self.held);
            held.values.insert(key.to_owned(), value);
            held.changed.insert(key.to_owned());
        }
        self.land_soon();
        Ok(())
    }

    fn remove(&self, key: &str) -> Result<(), StoreFault> {
        {
            let mut held = lock(&self.held);
            held.values.remove(key);
            held.changed.insert(key.to_owned());
        }
        self.land_soon();
        Ok(())
    }

    fn keys(&self) -> Vec<String> {
        lock(&self.held).values.keys().cloned().collect()
    }

    fn update(&self, key: &str, f: &mut dyn FnMut(&mut Option<Value>)) -> Result<(), StoreFault> {
        {
            let mut held = lock(&self.held);
            let before = held.values.get(key).cloned();
            let mut slot = before.clone();
            f(&mut slot);
            if slot != before {
                match slot {
                    Some(value) => held.values.insert(key.to_owned(), value),
                    None => held.values.remove(key),
                };
                held.changed.insert(key.to_owned());
            }
        }
        self.land_soon();
        Ok(())
    }
}
