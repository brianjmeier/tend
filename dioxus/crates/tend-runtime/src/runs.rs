//! The runs the runtime owns: each listed while it runs, ended where it waits by a cancel, the
//! shutdown or its deadline, and kept from taking the daemon down when it panics.

use std::any::Any;
use std::collections::BTreeMap;
use std::future::Future;
use std::panic::AssertUnwindSafe;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::FutureExt;
use futures::channel::oneshot;
use futures::future::{self, Either};
use tend_sdk::world::{Id, World};
use tend_sdk::{Refusal, RefusalKind};

use crate::SLOW_STEP;

/// One run: a call or a rule run, minted by the world's ids.
pub type RunId = Id;

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

enum Stop {
    Cancelled,
    ShuttingDown,
    Overran(Duration),
}

/// A run while it runs: what it is, the step it waits on and how long each step took.
pub(crate) struct Live {
    pub(crate) what: String,
    step: Mutex<Option<String>>,
    steps: Mutex<Vec<(String, Duration)>>,
    stop: Mutex<Option<oneshot::Sender<Stop>>>,
}

impl Live {
    /// Waits on `work` as the step `name`: past `SLOW_STEP` it logs one line and keeps waiting.
    pub(crate) async fn step<T>(&self, world: &World, name: String, work: impl Future<Output = T>) -> T {
        *lock(&self.step) = Some(name.clone());
        let started = world.clock.now();
        let slow = world.timers.sleep_until(started + SLOW_STEP);
        let value = match future::select(std::pin::pin!(work), slow).await {
            Either::Left((value, _)) => value,
            Either::Right(((), work)) => {
                tracing::warn!("{}: {name} waited past {} s", self.what, SLOW_STEP.as_secs());
                work.await
            }
        };
        lock(&self.steps).push((name, world.clock.now().since(started)));
        *lock(&self.step) = None;
        value
    }

    fn at(&self) -> String {
        lock(&self.step).as_ref().map_or_else(String::new, |step| format!(" at {step}"))
    }

    /// One line naming the slowest steps, longest first.
    fn slowest(&self) -> String {
        let mut steps = lock(&self.steps).clone();
        steps.sort_by_key(|(_, took)| std::cmp::Reverse(*took));
        let named: Vec<String> = steps.iter().take(3).map(|(step, took)| format!("{step} ({} s)", took.as_secs())).collect();
        if named.is_empty() { "no named steps".to_owned() } else { named.join(", ") }
    }
}

#[derive(Default)]
pub(crate) struct Runs {
    live: Mutex<BTreeMap<RunId, Arc<Live>>>,
    shutting_down: AtomicBool,
}

/// Unlists its run when the run ends, however it ends.
struct Listed<'a> {
    runs: &'a Runs,
    id: RunId,
}

impl Drop for Listed<'_> {
    fn drop(&mut self) {
        lock(&self.runs.live).remove(&self.id);
    }
}

fn gone(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Gone, why }
}

fn panic_message(payload: &(dyn Any + Send)) -> &str {
    payload.downcast_ref::<&str>().copied().or_else(|| payload.downcast_ref::<String>().map(String::as_str)).unwrap_or("a panic with no message")
}

impl Runs {
    pub(crate) fn cancel(&self, run: &RunId) -> bool {
        let stop = lock(&self.live).get(run).and_then(|live| lock(&live.stop).take());
        stop.is_some_and(|stop| stop.send(Stop::Cancelled).is_ok())
    }

    pub(crate) fn live(&self) -> Vec<(RunId, String)> {
        lock(&self.live).iter().map(|(id, live)| (id.clone(), format!("{}{}", live.what, live.at()))).collect()
    }

    pub(crate) fn shut_down(&self) {
        let live = lock(&self.live);
        self.shutting_down.store(true, Ordering::Release);
        for stop in live.values().filter_map(|live| lock(&live.stop).take()) {
            let _ = stop.send(Stop::ShuttingDown);
        }
    }

    pub(crate) fn is_shutting_down(&self) -> bool {
        self.shutting_down.load(Ordering::Acquire)
    }

    /// Runs `work` as one listed run until it ends, or until a cancel, the shutdown or `deadline`
    /// drops it where it waits, which ends it with a refusal, or it panics, which ends it with what
    /// `panicked` makes of the words naming the run and the panic; each is logged once. A run with
    /// a deadline that takes longer than `SLOW_STEP` logs its slowest steps.
    pub(crate) async fn scoped<T, F>(
        &self,
        world: &World,
        what: String,
        deadline: Option<Duration>,
        panicked: impl FnOnce(String) -> T,
        work: impl FnOnce(Arc<Live>) -> F,
    ) -> Result<T, Refusal>
    where
        F: Future<Output = T>,
    {
        let id = world.ids.mint();
        let (tell, told) = oneshot::channel();
        let live = Arc::new(Live { what, step: Mutex::default(), steps: Mutex::default(), stop: Mutex::new(Some(tell)) });
        {
            let mut listed = lock(&self.live);
            if self.is_shutting_down() {
                return Err(gone(format!("{}: the daemon is shutting down", live.what)));
            }
            listed.insert(id.clone(), live.clone());
        }
        let _listed = Listed { runs: self, id };
        let started = world.clock.now();
        let overran = match deadline {
            Some(limit) => world.timers.sleep_until(started + limit).map(move |()| Stop::Overran(limit)).left_future(),
            None => future::pending().right_future(),
        };
        let stopped = future::select(told.map(|told| told.unwrap_or(Stop::Cancelled)), overran).map(|either| either.factor_first().0);
        match future::select(std::pin::pin!(AssertUnwindSafe(work(live.clone())).catch_unwind()), std::pin::pin!(stopped)).await {
            Either::Left((Ok(value), _)) => {
                let took = world.clock.now().since(started);
                if deadline.is_some() && took >= SLOW_STEP {
                    tracing::warn!("{} took {} s; slowest steps: {}", live.what, took.as_secs(), live.slowest());
                }
                Ok(value)
            }
            Either::Left((Err(payload), _)) => {
                let why = format!("{} panicked: {}", live.what, panic_message(payload.as_ref()));
                tracing::error!("{why}");
                Ok(panicked(why))
            }
            Either::Right((Stop::Cancelled, _)) => Err(gone(format!("{} was cancelled{}", live.what, live.at()))),
            Either::Right((Stop::ShuttingDown, _)) => {
                tracing::warn!("shutdown let go of the {}{}", live.what, live.at());
                Err(gone(format!("{}: the daemon is shutting down", live.what)))
            }
            Either::Right((Stop::Overran(limit), _)) => {
                let why = format!("{} waited past {} s{}, so it was cancelled", live.what, limit.as_secs(), live.at());
                tracing::warn!("{why}");
                Err(Refusal { kind: RefusalKind::Unreachable, why })
            }
        }
    }
}
