//! The one update operation a desktop has in flight, and the artifact it
//! retains between them. The backend provides the bounded, authenticated
//! check/download/install; this owner provides the ownership: one task at a
//! time, an opaque token per checked artifact, install consumed once.

use serde::Serialize;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex, MutexGuard};
use tokio::task::JoinHandle;

pub type Work<T> = Pin<Box<dyn Future<Output = Result<T, String>> + Send + 'static>>;
pub type Progress = Arc<dyn Fn(u64, Option<u64>) + Send + Sync>;

pub struct Checked<A> {
    pub version: String,
    pub notes: Option<String>,
    pub artifact: A,
}

/// Production Bytes is Vec<u8>. It is deliberately not Clone. Download must
/// return only authenticated, bounded bytes and must own its cancellable work
/// inside its future (no detached child). Install must join its actual installer
/// before returning. This owner never aborts an installer after admission.
pub trait Backend: Send + Sync + 'static {
    type Artifact: Send + Sync + 'static;
    type Bytes: AsRef<[u8]> + Send + 'static;
    type InstallPermit: Send + 'static;
    fn check(&self) -> Work<Option<Checked<Self::Artifact>>>;
    fn download(&self, artifact: Arc<Self::Artifact>, progress: Progress) -> Work<Self::Bytes>;
    /** Must finish before any installed file can change. Dropping the permit
     *  releases its admission fence if installation fails or is interrupted. */
    fn prepare_install(&self) -> Work<Self::InstallPermit>;
    fn install(&self, artifact: Arc<Self::Artifact>, bytes: Self::Bytes, permit: Self::InstallPermit) -> Work<Self::InstallPermit>;
    fn commit_install(&self, permit: &Self::InstallPermit) -> Work<()>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Unavailable,
    Idle,
    Checking,
    Available,
    Downloading,
    Ready,
    Installing,
    Failed,
    Incomplete,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub revision: u64,
    pub phase: Phase,
    pub current_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub downloaded: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

struct State<B: Backend> {
    view: Snapshot,
    generation: u64,
    checked: Option<Arc<B::Artifact>>,
    bytes: Option<B::Bytes>,
    closed: bool,
    install_entered: bool,
    installed_permit: Option<B::InstallPermit>,
}

impl<B: Backend> State<B> {
    fn advance(&mut self) -> Result<(), String> {
        // Every revision is exactly representable by the JavaScript receiver.
        if self.view.revision >= 9_007_199_254_740_991 {
            self.closed = true;
            return Err("The update status counter is exhausted. Restart Tend.".into());
        }
        self.view.revision += 1;
        Ok(())
    }
    fn clear_artifact(&mut self) {
        self.checked = None;
        self.bytes = None;
        self.view.version = None;
        self.view.token = None;
        self.view.downloaded = None;
        self.view.total = None;
        self.view.notes = None;
    }
}

/// One desktop lifetime. Call shutdown().await from the native shutdown owner.
/// Event callbacks must be nonblocking and must not panic. Their revisions allow
/// clients to reject reordered IPC events. No callback runs under the state lock.
/// The installed callback only schedules the existing shutdown/restart path;
/// it must not synchronously join this owner from inside the installer task.
pub struct Updater<B: Backend> {
    backend: Arc<B>,
    state: Mutex<State<B>>,
    task: tokio::sync::Mutex<Option<JoinHandle<()>>>,
    emit: Arc<dyn Fn(Snapshot) + Send + Sync>,
    installed: Arc<dyn Fn() + Send + Sync>,
}

impl<B: Backend> Updater<B> {
    pub fn new(
        current_version: String,
        backend: Arc<B>,
        unavailable: Option<String>,
        emit: Arc<dyn Fn(Snapshot) + Send + Sync>,
        installed: Arc<dyn Fn() + Send + Sync>,
    ) -> Arc<Self> {
        Arc::new(Self {
            backend,
            emit,
            installed,
            task: tokio::sync::Mutex::new(None),
            state: Mutex::new(State {
                view: Snapshot {
                    revision: 0,
                    phase: if unavailable.is_some() {
                        Phase::Unavailable
                    } else {
                        Phase::Idle
                    },
                    current_version,
                    version: None,
                    token: None,
                    downloaded: None,
                    total: None,
                    message: unavailable,
                    notes: None,
                },
                generation: 0,
                checked: None,
                bytes: None,
                closed: false,
                install_entered: false,
                installed_permit: None,
            }),
        })
    }
    fn lock(&self) -> Result<MutexGuard<'_, State<B>>, String> {
        self.state
            .lock()
            .map_err(|_| "The update owner is unavailable. Restart Tend.".into())
    }
    pub fn read(&self) -> Result<Snapshot, String> {
        Ok(self.lock()?.view.clone())
    }

    /// The async guard is the admission reservation. Await a borrowed handle:
    /// canceling this caller releases the guard but leaves task custody intact.
    async fn prepare(&self) -> Result<tokio::sync::MutexGuard<'_, Option<JoinHandle<()>>>, String> {
        let mut task = self
            .task
            .try_lock()
            .map_err(|_| "An update operation is still joining.".to_string())?;
        {
            let state = self.lock()?;
            if state.install_entered {
                return Err("The last installation did not finish. Reopen Tend and check its version.".into());
            }
            if state.closed || state.view.phase == Phase::Unavailable {
                return Err("Updates are unavailable for this build.".into());
            }
            if matches!(
                state.view.phase,
                Phase::Checking | Phase::Downloading | Phase::Installing
            ) && task.as_ref().is_some_and(|task| !task.is_finished())
            {
                return Err("An update operation is already active.".into());
            }
        }
        if let Err(error) = Self::join(&mut task, false).await {
            let view = {
                let mut state = self.lock()?;
                state.clear_artifact();
                state.advance()?;
                state.view.phase = Phase::Failed;
                state.view.message = Some(format!(
                    "The update operation stopped unexpectedly: {error}"
                ));
                state.view.clone()
            };
            (self.emit)(view);
            return Err("The previous update operation stopped unexpectedly.".into());
        }
        Ok(task)
    }

    async fn join(task: &mut Option<JoinHandle<()>>, abort: bool) -> Result<(), String> {
        let result = if let Some(handle) = task.as_mut() {
            if abort {
                handle.abort();
            }
            // Never take the handle before this await. Dropping the caller must
            // not detach unfinished cleanup or an admitted installer.
            handle.await
        } else {
            return Ok(());
        };
        *task = None;
        match result {
            Ok(()) => Ok(()),
            Err(error) if error.is_cancelled() => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }

    pub async fn check(self: &Arc<Self>) -> Result<Snapshot, String> {
        let mut task = self.prepare().await?;
        let view = {
            let mut state = self.lock()?;
            state.advance()?;
            state.generation += 1;
            state.clear_artifact();
            state.view.phase = Phase::Checking;
            state.view.message = None;
            let generation = state.generation;
            let owner = Arc::downgrade(self);
            let backend = self.backend.clone();
            *task = Some(tokio::spawn(async move {
                let result = backend.check().await;
                if let Some(owner) = owner.upgrade() {
                    owner.finish(generation, move |state| match result {
                        Ok(Some(checked)) => {
                            state.checked = Some(Arc::new(checked.artifact));
                            state.view.version = Some(checked.version);
                            state.view.notes = checked.notes;
                            state.view.token = Some(format!("update-{generation}"));
                            state.view.phase = Phase::Available;
                        }
                        Ok(None) => {
                            state.view.phase = Phase::Idle;
                            state.view.message = Some("No newer version is available.".into());
                        }
                        Err(message) => {
                            state.view.phase = Phase::Failed;
                            state.view.message = Some(message);
                        }
                    });
                }
            }));
            state.view.clone()
        };
        (self.emit)(view.clone());
        Ok(view)
    }

    fn finish(&self, generation: u64, update: impl FnOnce(&mut State<B>)) {
        let view = {
            let Ok(mut state) = self.lock() else { return };
            if state.generation != generation {
                return;
            }
            if state.advance().is_err() {
                return;
            }
            update(&mut state);
            state.view.clone()
        };
        (self.emit)(view);
    }

    pub async fn download(self: &Arc<Self>, token: &str) -> Result<Snapshot, String> {
        let mut task = self.prepare().await?;
        let view = {
            let mut state = self.lock()?;
            if state.view.phase != Phase::Available || state.view.token.as_deref() != Some(token) {
                return Err("This update is no longer available. Check again.".into());
            }
            let Some(artifact) = state.checked.clone() else {
                return Err("The checked update is missing.".into());
            };
            state.advance()?;
            state.generation += 1;
            let generation = state.generation;
            state.view.phase = Phase::Downloading;
            state.view.token = Some(format!("update-{generation}"));
            state.view.downloaded = Some(0);
            state.view.total = None;
            state.view.message = None;
            let weak = Arc::downgrade(self);
            let progress: Progress = Arc::new(move |downloaded, total| {
                if downloaded > 512 * 1024 * 1024
                    || total.is_some_and(|n| n > 512 * 1024 * 1024 || downloaded > n)
                {
                    return;
                }
                if let Some(owner) = weak.upgrade() {
                    let view = {
                        let Ok(mut state) = owner.lock() else { return };
                        if state.generation != generation
                            || state.view.phase != Phase::Downloading
                            || downloaded < state.view.downloaded.unwrap_or(0)
                        {
                            return;
                        }
                        if state.advance().is_err() {
                            return;
                        }
                        state.view.downloaded = Some(downloaded);
                        state.view.total = total;
                        state.view.clone()
                    };
                    (owner.emit)(view);
                }
            });
            let owner = Arc::downgrade(self);
            let backend = self.backend.clone();
            *task = Some(tokio::spawn(async move {
                let result = backend.download(artifact, progress).await;
                if let Some(owner) = owner.upgrade() {
                    owner.finish(generation, move |state| match result {
                        Ok(bytes) => {
                            state.bytes = Some(bytes);
                            state.view.phase = Phase::Ready;
                        }
                        Err(message) => {
                            state.clear_artifact();
                            state.view.phase = Phase::Failed;
                            state.view.message = Some(message);
                        }
                    });
                }
            }));
            state.view.clone()
        };
        (self.emit)(view.clone());
        Ok(view)
    }

    pub async fn install(self: &Arc<Self>, token: &str) -> Result<Snapshot, String> {
        let mut task = self.prepare().await?;
        {
            let state = self.lock()?;
            if state.view.phase != Phase::Ready || state.view.token.as_deref() != Some(token) {
                return Err("This verified update is no longer ready.".into());
            }
            if state.checked.is_none() || state.bytes.is_none() {
                return Err("The verified update is missing.".into());
            }
        }
        let permit = match self.backend.prepare_install().await {
            Ok(permit) => permit,
            Err(message) => {
                let view = {
                    let mut state = self.lock()?;
                    state.advance()?;
                    state.view.message = Some(message.clone());
                    state.view.clone()
                };
                (self.emit)(view);
                return Err(message);
            }
        };
        let view = {
            let mut state = self.lock()?;
            if state.view.phase != Phase::Ready || state.view.token.as_deref() != Some(token) {
                return Err("This verified update is no longer ready.".into());
            }
            let (Some(artifact), Some(bytes)) = (state.checked.take(), state.bytes.take()) else {
                return Err("The verified update is missing.".into());
            };
            state.advance()?;
            state.generation += 1;
            let generation = state.generation;
            state.install_entered = true;
            state.view.token = None;
            state.view.phase = Phase::Installing;
            let owner = Arc::downgrade(self);
            let backend = self.backend.clone();
            *task = Some(tokio::spawn(async move {
                let result = backend.install(artifact, bytes, permit).await;
                if let Some(owner) = owner.upgrade() {
                    match result {
                        Ok(permit) => {
                            let committed = backend.commit_install(&permit).await;
                            let Ok(mut state) = owner.lock() else { return };
                            state.installed_permit = Some(permit);
                            drop(state);
                            match committed {
                                Ok(()) => (owner.installed)(),
                                Err(message) => owner.finish(generation, |state| {
                                    state.view.phase = Phase::Incomplete;
                                    state.view.message = Some(format!("The files were installed, but the old daemon could not complete its update handoff. Keep Tend open and check its daemon log. {message}"));
                                }),
                            }
                        }
                        Err(message) => owner.finish(generation, |state| {
                            state.view.phase = Phase::Incomplete;
                            state.view.message = Some(format!("Installation may be incomplete. Reopen Tend and check its version; if Tend is missing, reinstall it from the release page. {message}"));
                        }),
                    }
                }
            }));
            state.view.clone()
        };
        (self.emit)(view.clone());
        Ok(view)
    }

    pub async fn cancel(&self) -> Result<Snapshot, String> {
        let mut task = self.task.lock().await;
        {
            let mut state = self.lock()?;
            if state.closed || !matches!(state.view.phase, Phase::Checking | Phase::Downloading) {
                return Err("Only an active update check or download can be canceled.".into());
            }
            state.generation += 1;
        }
        Self::join(&mut task, true)
            .await
            .map_err(|error| format!("Update cancellation failed: {error}"))?;
        let view = {
            let mut state = self.lock()?;
            state.clear_artifact();
            state.advance()?;
            state.view.phase = Phase::Idle;
            state.view.message = None;
            state.view.clone()
        };
        (self.emit)(view.clone());
        Ok(view)
    }

    /// Joins the operation in flight; installation is joined, never aborted.
    /// The shell's exit path is synchronous and ends in the process, so only
    /// tests have a caller.
    #[cfg(test)]
    pub async fn shutdown(&self) -> Result<(), String> {
        let mut task = self.task.lock().await;
        let install = {
            let mut state = self.lock()?;
            state.closed = true;
            if !state.install_entered {
                state.generation += 1;
            }
            state.install_entered
        };
        Self::join(&mut task, !install)
            .await
            .map_err(|error| format!("Update shutdown failed: {error}"))?;
        self.lock()?.clear_artifact();
        Ok(())
    }
}

impl<B: Backend> Drop for Updater<B> {
    fn drop(&mut self) {
        // Last-resort cancellation only. Successful shutdown requires the joined
        // async method above; Drop cannot claim that a foreign owner was joined.
        if let Ok(state) = self.state.get_mut() {
            if !state.install_entered {
                if let Some(task) = self.task.get_mut() {
                    task.abort();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use tokio::sync::Notify;

    struct Bytes(Vec<u8>, Arc<AtomicUsize>);
    impl AsRef<[u8]> for Bytes {
        fn as_ref(&self) -> &[u8] {
            &self.0
        }
    }
    impl Drop for Bytes {
        fn drop(&mut self) {
            self.1.fetch_add(1, Ordering::SeqCst);
        }
    }
    struct Permit(Arc<AtomicUsize>);
    impl Drop for Permit {
        fn drop(&mut self) { self.0.fetch_add(1, Ordering::SeqCst); }
    }
    struct Fake {
        check_gate: Arc<Notify>,
        download_gate: Arc<Notify>,
        install_gate: Arc<Notify>,
        progress: Mutex<Option<Progress>>,
        drops: Arc<AtomicUsize>,
        installs: AtomicUsize,
        refuse_preflight: AtomicBool,
        refuse_commit: AtomicBool,
        permit_drops: Arc<AtomicUsize>,
        fail_install: bool,
    }
    impl Backend for Fake {
        type Artifact = ();
        type Bytes = Bytes;
        type InstallPermit = Permit;
        fn check(&self) -> Work<Option<Checked<()>>> {
            let gate = self.check_gate.clone();
            Box::pin(async move {
                gate.notified().await;
                Ok(Some(Checked {
                    version: "2.0.0".into(),
                    notes: None,
                    artifact: (),
                }))
            })
        }
        fn download(&self, _: Arc<()>, progress: Progress) -> Work<Bytes> {
            *self.progress.lock().unwrap() = Some(progress);
            let gate = self.download_gate.clone();
            let drops = self.drops.clone();
            Box::pin(async move {
                let bytes = Bytes(vec![1, 2, 3], drops);
                gate.notified().await;
                Ok(bytes)
            })
        }
        fn prepare_install(&self) -> Work<Permit> {
            let refused = self.refuse_preflight.load(Ordering::SeqCst);
            let drops = self.permit_drops.clone();
            Box::pin(async move {
                if refused { Err("An active conversation has not settled.".into()) } else { Ok(Permit(drops)) }
            })
        }
        fn install(&self, _: Arc<()>, bytes: Bytes, permit: Permit) -> Work<Permit> {
            self.installs.fetch_add(1, Ordering::SeqCst);
            let gate = self.install_gate.clone();
            let fail = self.fail_install;
            Box::pin(async move {
                gate.notified().await;
                drop(bytes);
                if fail {
                    Err("package lock".into())
                } else {
                    Ok(permit)
                }
            })
        }
        fn commit_install(&self, _: &Permit) -> Work<()> {
            let refused = self.refuse_commit.load(Ordering::SeqCst);
            Box::pin(async move { if refused { Err("handoff refused".into()) } else { Ok(()) } })
        }
    }
    fn world(fail_install: bool) -> (Arc<Updater<Fake>>, Arc<Fake>, Arc<AtomicUsize>) {
        let backend = Arc::new(Fake {
            check_gate: Arc::new(Notify::new()),
            download_gate: Arc::new(Notify::new()),
            install_gate: Arc::new(Notify::new()),
            progress: Mutex::new(None),
            drops: Arc::new(AtomicUsize::new(0)),
            installs: AtomicUsize::new(0),
            refuse_preflight: AtomicBool::new(false),
            refuse_commit: AtomicBool::new(false),
            permit_drops: Arc::new(AtomicUsize::new(0)),
            fail_install,
        });
        let restarts = Arc::new(AtomicUsize::new(0));
        let observed = restarts.clone();
        (
            Updater::new(
                "1.0.0".into(),
                backend.clone(),
                None,
                Arc::new(|_| {}),
                Arc::new(move || {
                    observed.fetch_add(1, Ordering::SeqCst);
                }),
            ),
            backend,
            restarts,
        )
    }
    async fn phase<B: Backend>(owner: &Updater<B>, expected: Phase) -> Snapshot {
        tokio::time::timeout(std::time::Duration::from_secs(2), async {
            loop {
                let state = owner.read().unwrap();
                if state.phase == expected {
                    return state;
                }
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap()
    }
    async fn ready(owner: &Arc<Updater<Fake>>, backend: &Fake) -> String {
        owner.check().await.unwrap();
        backend.check_gate.notify_one();
        let available = phase(owner, Phase::Available).await;
        owner
            .download(available.token.as_deref().unwrap())
            .await
            .unwrap();
        backend.download_gate.notify_one();
        phase(owner, Phase::Ready).await.token.unwrap()
    }
    #[tokio::test]
    async fn concurrent_checks_are_refused_and_cancel_joins() {
        let (owner, backend, _) = world(false);
        owner.check().await.unwrap();
        assert!(owner.check().await.is_err());
        let idle = owner.cancel().await.unwrap();
        backend.check_gate.notify_one();
        tokio::task::yield_now().await;
        assert_eq!(owner.read().unwrap(), idle);
        owner.shutdown().await.unwrap();
    }
    #[tokio::test]
    async fn cancellation_drops_download_bytes_and_fences_late_progress() {
        let (owner, backend, _) = world(false);
        owner.check().await.unwrap();
        backend.check_gate.notify_one();
        let available = phase(&owner, Phase::Available).await;
        owner
            .download(available.token.as_deref().unwrap())
            .await
            .unwrap();
        while backend.progress.lock().unwrap().is_none() {
            tokio::task::yield_now().await;
        }
        let progress = backend.progress.lock().unwrap().clone().unwrap();
        progress(2, Some(3));
        let canceled = owner.cancel().await.unwrap();
        assert_eq!(backend.drops.load(Ordering::SeqCst), 1);
        progress(3, Some(3));
        assert_eq!(owner.read().unwrap(), canceled);
        assert!(
            owner
                .install(available.token.as_deref().unwrap())
                .await
                .is_err()
        );
        owner.shutdown().await.unwrap();
    }
    #[tokio::test]
    async fn active_turn_preflight_refuses_before_installer_and_retains_ready_bytes_for_retry() {
        let (owner, backend, restarts) = world(false);
        let token = ready(&owner, &backend).await;
        backend.refuse_preflight.store(true, Ordering::SeqCst);
        assert!(owner.install(&token).await.unwrap_err().contains("active conversation"));
        let refused = owner.read().unwrap();
        assert_eq!(refused.token.as_deref(), Some(token.as_str()));
        assert!(refused.message.unwrap().contains("active conversation"));
        assert_eq!(backend.installs.load(Ordering::SeqCst), 0);
        assert_eq!(backend.drops.load(Ordering::SeqCst), 0);
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        backend.refuse_preflight.store(false, Ordering::SeqCst);
        owner.install(&token).await.unwrap();
        backend.install_gate.notify_one();
        while restarts.load(Ordering::SeqCst) == 0 { tokio::task::yield_now().await; }
        assert_eq!(backend.installs.load(Ordering::SeqCst), 1);
    }
    #[tokio::test]
    async fn install_consumes_verified_token_once_and_success_requests_one_restart() {
        let (owner, backend, restarts) = world(false);
        let token = ready(&owner, &backend).await;
        assert!(owner.install("wrong").await.is_err());
        owner.install(&token).await.unwrap();
        assert!(owner.install(&token).await.is_err());
        assert!(owner.cancel().await.is_err());
        backend.install_gate.notify_one();
        owner.shutdown().await.unwrap();
        assert_eq!(backend.installs.load(Ordering::SeqCst), 1);
        assert_eq!(restarts.load(Ordering::SeqCst), 1);
        assert_eq!(backend.drops.load(Ordering::SeqCst), 1);
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 0);
        drop(owner);
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 1);
    }
    #[tokio::test]
    async fn failed_install_is_terminal_and_cannot_reacquire_a_retry_token() {
        let (owner, backend, restarts) = world(true);
        let token = ready(&owner, &backend).await;
        owner.install(&token).await.unwrap();
        backend.install_gate.notify_one();
        let failed = phase(&owner, Phase::Incomplete).await;
        assert!(failed.message.unwrap().contains("may be incomplete"));
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 1);
        assert!(failed.token.is_none());
        assert!(owner.install(&token).await.is_err());
        assert!(owner.check().await.unwrap_err().contains("did not finish"));
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        assert_eq!(backend.drops.load(Ordering::SeqCst), 1);
        owner.shutdown().await.unwrap();
    }
    #[tokio::test]
    async fn a_failed_handoff_retains_the_socket_permit_and_does_not_restart() {
        let (owner, backend, restarts) = world(false);
        let token = ready(&owner, &backend).await;
        backend.refuse_commit.store(true, Ordering::SeqCst);
        owner.install(&token).await.unwrap();
        backend.install_gate.notify_one();
        let failed = phase(&owner, Phase::Incomplete).await;
        assert!(failed.message.unwrap().contains("handoff refused"));
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 0);
        drop(owner);
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 1);
    }
    #[tokio::test]
    async fn replacing_ready_artifact_drops_verified_bytes() {
        let (owner, backend, _) = world(false);
        ready(&owner, &backend).await;
        owner.check().await.unwrap();
        assert_eq!(backend.drops.load(Ordering::SeqCst), 1);
        owner.shutdown().await.unwrap();
    }

    struct JoinBarrier {
        entered: Arc<Notify>,
        release: Arc<(Mutex<bool>, std::sync::Condvar)>,
    }
    impl Drop for JoinBarrier {
        fn drop(&mut self) {
            self.entered.notify_one();
            let (lock, changed) = &*self.release;
            let released = lock.lock().unwrap();
            let _bounded = changed
                .wait_timeout_while(released, std::time::Duration::from_secs(2), |released| {
                    !*released
                })
                .unwrap();
        }
    }
    fn release_join(release: &Arc<(Mutex<bool>, std::sync::Condvar)>) {
        *release.0.lock().unwrap() = true;
        release.1.notify_all();
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn dropped_cancel_and_shutdown_callers_leave_join_custody_retryable() {
        for shutdown in [false, true] {
            let (owner, _, _) = world(false);
            let entered = Arc::new(Notify::new());
            let release = Arc::new((Mutex::new(false), std::sync::Condvar::new()));
            let barrier = JoinBarrier {
                entered: entered.clone(),
                release: release.clone(),
            };
            let (started, starting) = tokio::sync::oneshot::channel();
            let worker = tokio::spawn(async move {
                let _barrier = barrier;
                started.send(()).unwrap();
                std::future::pending::<()>().await;
            });
            owner.state.lock().unwrap().view.phase = Phase::Checking;
            *owner.task.lock().await = Some(worker);
            starting.await.unwrap();
            let first_owner = owner.clone();
            let first = tokio::spawn(async move {
                if shutdown {
                    first_owner.shutdown().await.map(|_| ())
                } else {
                    first_owner.cancel().await.map(|_| ())
                }
            });
            entered.notified().await;
            first.abort();
            assert!(first.await.unwrap_err().is_cancelled());
            let retry_owner = owner.clone();
            let retry = tokio::spawn(async move {
                if shutdown {
                    retry_owner.shutdown().await.map(|_| ())
                } else {
                    retry_owner.cancel().await.map(|_| ())
                }
            });
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            let stayed_joined = !retry.is_finished();
            release_join(&release);
            assert!(
                stayed_joined,
                "retry must retain the same unfinished cleanup"
            );
            retry.await.unwrap().unwrap();
            if !shutdown {
                owner.check().await.unwrap();
                owner.shutdown().await.unwrap();
            }
        }
    }

    #[tokio::test]
    async fn dropped_admission_and_install_shutdown_keep_the_original_task() {
        for install in [false, true] {
            let (owner, _, _) = world(false);
            let finish = Arc::new(Notify::new());
            let worker_finish = finish.clone();
            let worker = tokio::spawn(async move { worker_finish.notified().await });
            {
                let mut state = owner.state.lock().unwrap();
                state.view.phase = if install {
                    Phase::Installing
                } else {
                    Phase::Available
                };
                state.install_entered = install;
            }
            *owner.task.lock().await = Some(worker);
            let first_owner = owner.clone();
            let first = tokio::spawn(async move {
                if install {
                    first_owner.shutdown().await
                } else {
                    first_owner.check().await.map(|_| ())
                }
            });
            tokio::task::yield_now().await;
            assert!(!first.is_finished());
            first.abort();
            assert!(first.await.unwrap_err().is_cancelled());
            let retry_owner = owner.clone();
            let retry = tokio::spawn(async move {
                if install {
                    retry_owner.shutdown().await
                } else {
                    retry_owner.check().await.map(|_| ())
                }
            });
            tokio::task::yield_now().await;
            let retained = !retry.is_finished();
            finish.notify_one();
            assert!(
                retained,
                "admission/shutdown must still await the original task"
            );
            retry.await.unwrap().unwrap();
            if !install {
                owner.shutdown().await.unwrap();
            }
        }
    }
}
