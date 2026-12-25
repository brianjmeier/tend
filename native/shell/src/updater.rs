use crate::update_choice::{Offers, Standing};
use crate::update_state::{Candidate, Next, Prepared, State};
use serde::Serialize;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use tokio::task::JoinHandle;

pub type Work<T> = Pin<Box<dyn Future<Output = Result<T, String>> + Send + 'static>>;
pub type Installing<T> = Pin<Box<dyn Future<Output = Result<T, InstallFailure>> + Send + 'static>>;
pub type Preparing = Pin<Box<dyn Future<Output = Result<PathBuf, StageFailure>> + Send + 'static>>;
pub type Progress = Arc<dyn Fn(u64, Option<u64>) + Send + Sync>;
pub type Holding<T> = Pin<Box<dyn Future<Output = Result<T, HoldFailure>> + Send + 'static>>;
pub type Waited = Arc<dyn Fn(Waiting) + Send + Sync>;
pub type NextCheck = Arc<dyn Fn(u32) -> Option<String> + Send + Sync>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hold {
    WhenIdle,
    Forced,
}

#[derive(Debug, PartialEq, Eq)]
pub enum HoldFailure {
    Refused(String),
    ReCheck,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Waiting {
    pub conversations: u32,
    pub remote: u32,
    pub deploy: Option<String>,
}

#[derive(Debug)]
pub enum StageFailure {
    Refused(String),
    DryRun(String),
    Discarded(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Port {
    Never,
    OnSdkRefusal,
}

#[derive(Debug)]
pub enum InstallFailure {
    Untouched(String),
    Incomplete(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Asked {
    Person,
    Schedule,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Build {
    pub id: String,
    pub untested: bool,
}

pub struct Checked<A> {
    pub version: String,
    pub notes: Option<String>,
    pub build: Build,
    pub standing: Standing,
    pub page: Option<String>,
    pub artifact: A,
}

#[derive(Clone, Debug)]
pub struct Download {
    pub tarball: PathBuf,
    pub bytes: u64,
    pub sha256: [u8; 32],
}

pub trait Backend: Send + Sync + 'static {
    type Artifact: Send + Sync + 'static;
    type InstallPermit: Send + 'static;
    fn check(&self) -> Work<Option<Checked<Self::Artifact>>>;
    fn download(&self, artifact: Arc<Self::Artifact>, build: Build, progress: Progress) -> Work<Download>;
    fn stage(&self, build: Build, download: Download, port: Port) -> Preparing;
    fn prepare_install(&self, hold: Hold, waited: Waited) -> Holding<Self::InstallPermit>;
    fn install(&self, artifact: Arc<Self::Artifact>, build: Build, download: Download, permit: Self::InstallPermit) -> Installing<Self::InstallPermit>;
    fn commit_install(&self, permit: &Self::InstallPermit) -> Work<()>;
    fn offers(&self) -> Offers;
    fn choose(&self, offers: Offers) -> Result<(), String>;
    fn drop_staged(&self) -> Work<()>;
    fn running(&self) -> Standing;
    fn running_build(&self) -> String;
    fn refreshed_from(&self) -> Option<String>;
}

pub const ARTIFACT_CAP: u64 = 512 * 1024 * 1024;

fn commits_of(version: &semver::Version) -> Option<u64> {
    let hex = |part: &str, length: usize| part.len() == length && part.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
    let mut parts = version.build.as_str().split('.');
    let (commits, commit, digest) = (parts.next()?, parts.next()?, parts.next()?);
    let counted = (1..=18).contains(&commits.len()) && !commits.starts_with('0') && commits.bytes().all(|byte| byte.is_ascii_digit());
    (counted && hex(commit, 8) && hex(digest, 12) && parts.next().is_none()).then(|| commits.parse().ok()).flatten()
}

pub fn commits_in(build: &str) -> Option<u64> {
    commits_of(&semver::Version::parse(build).ok()?)
}

pub fn commit_in(build: &str) -> Option<String> {
    let version = semver::Version::parse(build).ok()?;
    commits_of(&version)?;
    version.build.as_str().split('.').nth(1).map(str::to_owned)
}

pub fn build_order(one: &str, other: &str) -> Option<std::cmp::Ordering> {
    let (one, other) = (semver::Version::parse(one).ok()?, semver::Version::parse(other).ok()?);
    let commits = match (commits_of(&one), commits_of(&other)) {
        (Some(one), Some(other)) => one.cmp(&other),
        _ => std::cmp::Ordering::Equal,
    };
    Some(one.cmp_precedence(&other).then(commits))
}

pub fn is_newer_build(than: &str, candidate: &str) -> bool {
    build_order(candidate, than).is_some_and(std::cmp::Ordering::is_gt)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Unavailable,
    Idle,
    Checking,
    Downloading,
    Ready,
    Staging,
    Staged,
    Waiting,
    Installing,
    Failed,
    Incomplete,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedBuild {
    pub build_id: String,
    pub untested: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub revision: u64,
    pub phase: Phase,
    pub current_version: String,
    pub version: Option<String>,
    pub token: Option<String>,
    pub downloaded: Option<u64>,
    pub total: Option<u64>,
    pub message: Option<String>,
    pub notes: Option<String>,
    pub staged: Option<StagedBuild>,
    pub waiting: Option<Waiting>,
    pub kept: Option<String>,
    pub refreshed_from: Option<String>,
    pub build: String,
    pub running: Standing,
    pub offered: Option<Standing>,
    pub page: Option<String>,
    pub offers: Offers,
}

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
        kept: Option<String>,
        backend: Arc<B>,
        unavailable: Option<String>,
        emit: Arc<dyn Fn(Snapshot) + Send + Sync>,
        installed: Arc<dyn Fn() + Send + Sync>,
        next_check: NextCheck,
    ) -> Arc<Self> {
        let (build, running, offers, refreshed_from) = (backend.running_build(), backend.running(), backend.offers(), backend.refreshed_from());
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
                    staged: None,
                    waiting: None,
                    kept,
                    refreshed_from,
                    build,
                    running,
                    offered: None,
                    page: None,
                    offers,
                },
                generation: 0,
                asked: Asked::Person,
                candidate: None,
                fallback: None,
                tries: None,
                closed: false,
                install_entered: false,
                installed_permit: None,
                next_check,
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
                Phase::Checking | Phase::Downloading | Phase::Staging | Phase::Waiting | Phase::Installing
            ) && task.as_ref().is_some_and(|task| !task.is_finished())
            {
                return Err("An update operation is already active.".into());
            }
        }
        if let Err(error) = Self::join(&mut task, false).await {
            let view = {
                let mut state = self.lock()?;
                state.forget();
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

    pub async fn check(self: &Arc<Self>, asked: Asked) -> Result<Snapshot, String> {
        let mut task = self.prepare().await?;
        let view = {
            let mut state = self.lock()?;
            state.advance()?;
            state.generation += 1;
            state.asked = asked;
            state.view.phase = Phase::Checking;
            state.view.message = None;
            let generation = state.generation;
            *task = Some(tokio::spawn(Self::refresh(
                Arc::downgrade(self),
                self.backend.clone(),
                generation,
            )));
            state.view.clone()
        };
        (self.emit)(view.clone());
        Ok(view)
    }

    async fn refresh(owner: Weak<Self>, backend: Arc<B>, generation: u64) {
        let checked = backend.check().await;
        let running = backend.running();
        if let Some(next) = Self::step(&owner, generation, |state| {
            state.view.running = running;
            state.after_check(checked, generation)
        }) {
            Self::proceed(owner, backend, generation, next).await;
        }
    }

    pub async fn choose(self: &Arc<Self>, offers: Offers) -> Result<Snapshot, String> {
        let view = {
            let mut task = self.task.lock().await;
            {
                let mut state = self.lock()?;
                if state.closed || state.view.phase == Phase::Unavailable {
                    return Err("Updates are unavailable for this build.".into());
                }
                if state.install_entered || state.view.phase == Phase::Waiting {
                    return Err("An update is about to be installed. Cancel it first, then choose again.".into());
                }
                if state.view.phase == Phase::Staging {
                    return Err("An update is being prepared. Choose again when that is done.".into());
                }
                self.backend.choose(offers)?;
                state.generation += 1;
            }
            Self::join(&mut task, true).await.map_err(|error| format!("The update check could not be stopped: {error}"))?;
            if let Err(message) = self.backend.drop_staged().await {
                eprintln!("[tend] the dropped update stays: {message}");
            }
            let mut state = self.lock()?;
            state.advance()?;
            state.forget();
            state.view.phase = Phase::Idle;
            state.view.message = None;
            state.view.offers = offers;
            state.view.running = self.backend.running();
            state.view.clone()
        };
        (self.emit)(view);
        self.check(Asked::Person).await
    }

    async fn proceed(owner: Weak<Self>, backend: Arc<B>, generation: u64, next: Next<B::Artifact>) {
        let (build, download, port) = match next {
            Next::Rest => return,
            Next::Stage(build, download, port) => (build, download, port),
            Next::Download(artifact, build) => {
                let downloaded = backend
                    .download(artifact, build.clone(), Self::progress(owner.clone(), generation))
                    .await;
                let Some(Some(download)) = Self::step(&owner, generation, |state| state.after_download(downloaded)) else {
                    return;
                };
                (build, download, Port::Never)
            }
        };
        let staged = backend.stage(build, download, port).await;
        Self::step(&owner, generation, |state| state.after_stage(staged));
    }

    fn progress(owner: Weak<Self>, generation: u64) -> Progress {
        Arc::new(move |downloaded, total| {
            if downloaded > ARTIFACT_CAP || total.is_some_and(|n| n > ARTIFACT_CAP || downloaded > n) {
                return;
            }
            Self::step(&owner, generation, |state| {
                if state.view.phase == Phase::Downloading
                    && downloaded >= state.view.downloaded.unwrap_or(0)
                {
                    state.view.downloaded = Some(downloaded);
                    state.view.total = total;
                }
            });
        })
    }

    fn step<T>(owner: &Weak<Self>, generation: u64, update: impl FnOnce(&mut State<B>) -> T) -> Option<T> {
        owner.upgrade()?.apply(generation, update)
    }

    fn apply<T>(&self, generation: u64, update: impl FnOnce(&mut State<B>) -> T) -> Option<T> {
        let (view, value) = {
            let mut state = self.lock().ok()?;
            if state.generation != generation || state.advance().is_err() {
                return None;
            }
            let value = update(&mut state);
            (state.view.clone(), value)
        };
        (self.emit)(view);
        Some(value)
    }

    pub async fn install(self: &Arc<Self>, token: &str) -> Result<Snapshot, String> {
        let mut task = self.prepare().await?;
        let view = {
            let mut state = self.lock()?;
            if state.view.phase != Phase::Staged || !Self::installable(&state, token) {
                return Err("This prepared update is no longer ready.".into());
            }
            state.advance()?;
            state.generation += 1;
            let generation = state.generation;
            state.view.phase = Phase::Waiting;
            state.view.message = None;
            state.view.waiting = None;
            *task = Some(tokio::spawn(Self::hold_then_install(
                Arc::downgrade(self),
                self.backend.clone(),
                generation,
                token.to_owned(),
                Hold::WhenIdle,
            )));
            state.view.clone()
        };
        (self.emit)(view.clone());
        Ok(view)
    }

    pub async fn switch_now(self: &Arc<Self>) -> Result<Snapshot, String> {
        let mut task = self.task.lock().await;
        let token = {
            let mut state = self.lock()?;
            let token = state.candidate.as_ref().map(|candidate| candidate.token.clone());
            let Some(token) = token.filter(|token| !state.closed && state.view.phase == Phase::Waiting && Self::installable(&state, token)) else {
                return Err("Only an update that waits can switch now.".into());
            };
            state.generation += 1;
            token
        };
        Self::join(&mut task, true)
            .await
            .map_err(|error| format!("The waiting update could not be switched: {error}"))?;
        let view = {
            let mut state = self.lock()?;
            state.advance()?;
            state.generation += 1;
            let generation = state.generation;
            state.view.waiting = None;
            *task = Some(tokio::spawn(Self::hold_then_install(
                Arc::downgrade(self),
                self.backend.clone(),
                generation,
                token,
                Hold::Forced,
            )));
            state.view.clone()
        };
        (self.emit)(view.clone());
        Ok(view)
    }

    fn installable(state: &State<B>, token: &str) -> bool {
        state.candidate.as_ref().is_some_and(|candidate| {
            candidate.token == token && matches!(candidate.prepared, Prepared::Staged(..))
        })
    }

    fn waited(owner: Weak<Self>, generation: u64) -> Waited {
        Arc::new(move |waiting| {
            Self::step(&owner, generation, |state| {
                if state.view.phase == Phase::Waiting {
                    state.view.waiting = Some(waiting);
                }
            });
        })
    }

    async fn hold_then_install(owner: Weak<Self>, backend: Arc<B>, generation: u64, token: String, hold: Hold) {
        let held = backend.prepare_install(hold, Self::waited(owner.clone(), generation)).await;
        let Some(this) = owner.upgrade() else { return };
        let permit = match held {
            Ok(permit) => permit,
            Err(HoldFailure::Refused(message)) => {
                this.apply(generation, |state| {
                    state.rest();
                    state.view.message = Some(message);
                });
                return;
            }
            Err(HoldFailure::ReCheck) => {
                this.apply(generation, State::rest);
                tokio::spawn(async move {
                    if let Err(message) = this.check(Asked::Schedule).await {
                        eprintln!("[tend] the update could not be checked again: {message}");
                    }
                });
                return;
            }
        };
        let (artifact, build, download, view) = {
            let Ok(mut state) = this.lock() else { return };
            if state.generation != generation || state.view.phase != Phase::Waiting || !Self::installable(&state, &token) {
                return;
            }
            let Some(Candidate { artifact, build, prepared: Prepared::Staged(download), .. }) = state.candidate.take() else {
                return;
            };
            if state.advance().is_err() {
                return;
            }
            state.install_entered = true;
            state.view.token = None;
            state.view.staged = None;
            state.view.waiting = None;
            state.view.phase = Phase::Installing;
            (artifact, build, download, state.view.clone())
        };
        (this.emit)(view);
        drop(this);
        let result = backend.install(artifact, build, download, permit).await;
        let Some(owner) = owner.upgrade() else { return };
        let incomplete = match result {
            Ok(permit) => {
                let committed = backend.commit_install(&permit).await;
                let Ok(mut state) = owner.lock() else { return };
                state.installed_permit = Some(permit);
                drop(state);
                match committed {
                    Ok(()) => {
                        (owner.installed)();
                        return;
                    }
                    Err(message) => format!("The files were installed, but the old daemon could not complete its update handoff. Keep Tend open and check its daemon log. {message}"),
                }
            }
            Err(InstallFailure::Untouched(message)) => {
                owner.apply(generation, |state| {
                    state.install_entered = false;
                    state.describe();
                    state.view.phase = Phase::Failed;
                    state.view.message = Some(message);
                });
                return;
            }
            Err(InstallFailure::Incomplete(message)) => format!("Installation may be incomplete. Reopen Tend and check its version; if Tend is missing, put it back with bun run install:local. {message}"),
        };
        owner.apply(generation, |state| {
            state.view.phase = Phase::Incomplete;
            state.view.message = Some(incomplete);
        });
    }

    pub async fn cancel(&self) -> Result<Snapshot, String> {
        let mut task = self.task.lock().await;
        {
            let mut state = self.lock()?;
            if state.closed || !matches!(state.view.phase, Phase::Checking | Phase::Downloading | Phase::Waiting) {
                return Err("Only an active update check, download or wait can be canceled.".into());
            }
            state.generation += 1;
        }
        Self::join(&mut task, true)
            .await
            .map_err(|error| format!("Update cancellation failed: {error}"))?;
        let view = {
            let mut state = self.lock()?;
            state.advance()?;
            if state.view.phase == Phase::Downloading {
                state.held_back();
            }
            state.rest();
            state.view.clone()
        };
        (self.emit)(view.clone());
        Ok(view)
    }

    pub fn settle_refresh(&self) -> Result<Snapshot, String> {
        let view = {
            let mut state = self.lock()?;
            if state.view.refreshed_from.is_none() {
                return Ok(state.view.clone());
            }
            state.advance()?;
            state.view.refreshed_from = None;
            state.view.clone()
        };
        (self.emit)(view.clone());
        Ok(view)
    }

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
        self.lock()?.forget();
        Ok(())
    }
}

impl<B: Backend> Drop for Updater<B> {
    fn drop(&mut self) {
        if let Ok(state) = self.state.get_mut()
            && !state.install_entered
            && let Some(task) = self.task.get_mut()
        {
            task.abort();
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, reason = "a test stops at the line whose setup failed")]
pub(crate) mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use tokio::sync::Notify;

    pub(crate) struct Gate {
        pub(crate) held: AtomicBool,
        open: Notify,
    }
    impl Gate {
        fn new(held: bool) -> Arc<Self> {
            Arc::new(Self { held: AtomicBool::new(held), open: Notify::new() })
        }
        async fn pass(&self) {
            if self.held.load(Ordering::SeqCst) {
                self.open.notified().await;
            }
        }
        pub(crate) fn release(&self) {
            self.open.notify_one();
        }
    }

    pub(crate) struct Permit(Arc<AtomicUsize>);
    impl Drop for Permit {
        fn drop(&mut self) { self.0.fetch_add(1, Ordering::SeqCst); }
    }
    pub(crate) struct Fake {
        offered: Mutex<(String, Build)>,
        check_gate: Arc<Gate>,
        download_gate: Arc<Gate>,
        pub(crate) install_gate: Arc<Gate>,
        stage_gate: Arc<Gate>,
        refuse_check: Mutex<Option<String>>,
        refuse_download: Mutex<Option<String>>,
        progress: Mutex<Option<Progress>>,
        downloads: Mutex<Vec<String>>,
        stages: Mutex<Vec<String>>,
        stage_ports: Mutex<Vec<Port>>,
        refuse_dry_run: Mutex<Option<String>>,
        refreshed: Mutex<Option<String>>,
        refuse_stage: Mutex<Option<String>>,
        installs: Mutex<Vec<(String, PathBuf)>>,
        refuse_preflight: AtomicBool,
        recheck_hold: AtomicBool,
        pub(crate) hold_gate: Arc<Gate>,
        hold_waits: Mutex<Option<Waiting>>,
        pub(crate) holds: Mutex<Vec<Hold>>,
        checks: AtomicUsize,
        offers: Mutex<Offers>,
        refuse_commit: AtomicBool,
        permit_drops: Arc<AtomicUsize>,
        fail_install: bool,
        withdrawn: AtomicBool,
        refuse_install: Mutex<Option<String>>,
    }
    impl Fake {
        fn offer(&self, version: &str, id: &str, untested: bool) {
            *self.offered.lock().unwrap() = (version.into(), Build { id: id.into(), untested });
        }
    }
    impl Backend for Fake {
        type Artifact = String;
        type InstallPermit = Permit;
        fn check(&self) -> Work<Option<Checked<String>>> {
            self.checks.fetch_add(1, Ordering::SeqCst);
            let gate = self.check_gate.clone();
            let (version, build) = self.offered.lock().unwrap().clone();
            let refused = self.refuse_check.lock().unwrap().clone();
            let withdrawn = self.withdrawn.load(Ordering::SeqCst);
            Box::pin(async move {
                gate.pass().await;
                if let Some(message) = refused {
                    return Err(message);
                }
                if withdrawn {
                    return Ok(None);
                }
                Ok(Some(Checked {
                    version,
                    notes: Some(build.id.clone()),
                    artifact: build.id.clone(),
                    standing: Standing::Released,
                    page: None,
                    build,
                }))
            })
        }
        fn download(&self, artifact: Arc<String>, build: Build, progress: Progress) -> Work<Download> {
            *self.progress.lock().unwrap() = Some(progress);
            self.downloads.lock().unwrap().push(build.id.clone());
            let gate = self.download_gate.clone();
            let refused = self.refuse_download.lock().unwrap().clone();
            Box::pin(async move {
                gate.pass().await;
                match refused {
                    Some(message) => Err(message),
                    None => Ok(Download { tarball: PathBuf::from(format!("/staged/{artifact}/Tend.app.tar.gz")), bytes: 3, sha256: [0; 32] }),
                }
            })
        }
        fn stage(&self, build: Build, download: Download, port: Port) -> Preparing {
            let tarball = download.tarball;
            self.stages.lock().unwrap().push(build.id.clone());
            self.stage_ports.lock().unwrap().push(port);
            let refused = self.refuse_stage.lock().unwrap().clone();
            let dry_run = self.refuse_dry_run.lock().unwrap().clone();
            let gate = self.stage_gate.clone();
            Box::pin(async move {
                gate.pass().await;
                match (dry_run, refused) {
                    (Some(message), _) => Err(StageFailure::DryRun(message)),
                    (None, Some(message)) => Err(StageFailure::Refused(message)),
                    (None, None) => Ok(tarball.with_file_name("Tend.app")),
                }
            })
        }
        fn prepare_install(&self, hold: Hold, waited: Waited) -> Holding<Permit> {
            self.holds.lock().unwrap().push(hold);
            let refused = self.refuse_preflight.load(Ordering::SeqCst);
            let recheck = self.recheck_hold.load(Ordering::SeqCst);
            let waiting = self.hold_waits.lock().unwrap().clone();
            let gate = self.hold_gate.clone();
            let drops = self.permit_drops.clone();
            Box::pin(async move {
                if let Some(waiting) = waiting {
                    waited(waiting);
                }
                if hold == Hold::WhenIdle {
                    gate.pass().await;
                }
                if refused {
                    Err(HoldFailure::Refused("An active conversation has not settled.".into()))
                } else if recheck {
                    Err(HoldFailure::ReCheck)
                } else {
                    Ok(Permit(drops))
                }
            })
        }
        fn install(&self, _: Arc<String>, build: Build, download: Download, permit: Permit) -> Installing<Permit> {
            self.installs.lock().unwrap().push((build.id, download.tarball));
            let gate = self.install_gate.clone();
            let fail = self.fail_install;
            let refused = self.refuse_install.lock().unwrap().clone();
            Box::pin(async move {
                gate.pass().await;
                if let Some(message) = refused {
                    return Err(InstallFailure::Untouched(message));
                }
                if fail {
                    Err(InstallFailure::Incomplete("package lock".into()))
                } else {
                    Ok(permit)
                }
            })
        }
        fn commit_install(&self, _: &Permit) -> Work<()> {
            let refused = self.refuse_commit.load(Ordering::SeqCst);
            Box::pin(async move { if refused { Err("handoff refused".into()) } else { Ok(()) } })
        }
        fn offers(&self) -> Offers {
            *self.offers.lock().unwrap()
        }
        fn choose(&self, offers: Offers) -> Result<(), String> {
            *self.offers.lock().unwrap() = offers;
            Ok(())
        }
        fn drop_staged(&self) -> Work<()> {
            Box::pin(async { Ok(()) })
        }
        fn running(&self) -> Standing {
            Standing::Released
        }
        fn running_build(&self) -> String {
            "1.0.0".into()
        }
        fn refreshed_from(&self) -> Option<String> {
            self.refreshed.lock().unwrap().clone()
        }
    }
    pub(crate) fn world(fail_install: bool) -> (Arc<Updater<Fake>>, Arc<Fake>, Arc<AtomicUsize>) {
        let backend = Arc::new(Fake {
            offered: Mutex::new(("2.0.0-alpha.86".into(), Build { id: "2.0.0-alpha.86+aaaaaaaaaaaa".into(), untested: false })),
            check_gate: Gate::new(false),
            download_gate: Gate::new(false),
            install_gate: Gate::new(true),
            stage_gate: Gate::new(false),
            refuse_check: Mutex::new(None),
            refuse_download: Mutex::new(None),
            progress: Mutex::new(None),
            downloads: Mutex::new(Vec::new()),
            stages: Mutex::new(Vec::new()),
            stage_ports: Mutex::new(Vec::new()),
            refuse_dry_run: Mutex::new(None),
            refreshed: Mutex::new(None),
            refuse_stage: Mutex::new(None),
            installs: Mutex::new(Vec::new()),
            refuse_preflight: AtomicBool::new(false),
            recheck_hold: AtomicBool::new(false),
            hold_gate: Gate::new(false),
            hold_waits: Mutex::new(None),
            holds: Mutex::new(Vec::new()),
            checks: AtomicUsize::new(0),
            offers: Mutex::new(Offers::Released),
            refuse_commit: AtomicBool::new(false),
            permit_drops: Arc::new(AtomicUsize::new(0)),
            fail_install,
            withdrawn: AtomicBool::new(false),
            refuse_install: Mutex::new(None),
        });
        let restarts = Arc::new(AtomicUsize::new(0));
        let observed = restarts.clone();
        (
            Updater::new(
                "1.0.0".into(),
                None,
                backend.clone(),
                None,
                Arc::new(|_| {}),
                Arc::new(move || {
                    observed.fetch_add(1, Ordering::SeqCst);
                }),
                Arc::new(|checks| Some(if checks == 1 { "19:40".into() } else { format!("19:40 and {} checks more", checks - 1) })),
            ),
            backend,
            restarts,
        )
    }
    pub(crate) async fn until<B: Backend>(owner: &Updater<B>, done: impl Fn(&Snapshot) -> bool) -> Snapshot {
        tokio::time::timeout(std::time::Duration::from_secs(2), async {
            loop {
                let state = owner.read().unwrap();
                if done(&state) {
                    return state;
                }
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap()
    }
    async fn phase<B: Backend>(owner: &Updater<B>, expected: Phase) -> Snapshot {
        until(owner, |state| state.phase == expected).await
    }
    async fn settled_on<B: Backend>(owner: &Arc<Updater<B>>, asked: Asked) -> Snapshot {
        owner.check(asked).await.unwrap();
        until(owner, |state| !matches!(state.phase, Phase::Checking | Phase::Downloading | Phase::Staging)).await
    }
    async fn settled<B: Backend>(owner: &Arc<Updater<B>>) -> Snapshot {
        settled_on(owner, Asked::Person).await
    }
    pub(crate) async fn staged(owner: &Arc<Updater<Fake>>) -> String {
        let staged = settled(owner).await;
        assert_eq!(staged.phase, Phase::Staged, "{staged:?}");
        staged.token.unwrap()
    }

    #[tokio::test]
    async fn a_candidate_that_was_downloaded_is_not_installed_after_switching_back() {
        let (owner, backend, _) = world(false);
        assert_eq!(owner.choose(Offers::Candidates).await.unwrap().offers, Offers::Candidates);
        let token = until(&owner, |state| state.phase == Phase::Staged).await.token.unwrap();
        *backend.refuse_check.lock().unwrap() = Some("The update channel could not be reached".into());
        owner.choose(Offers::Released).await.unwrap();
        let after = phase(&owner, Phase::Failed).await;
        assert_eq!((after.offers, after.version, after.staged), (Offers::Released, None, None));
        assert!(owner.install(&token).await.is_err());
        assert!(backend.installs.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn the_choice_waits_while_an_update_is_being_prepared() {
        let (owner, backend, _) = world(false);
        backend.stage_gate.held.store(true, Ordering::SeqCst);
        owner.check(Asked::Person).await.unwrap();
        phase(&owner, Phase::Staging).await;
        assert!(owner.choose(Offers::Candidates).await.is_err(), "a second preparation could overlap the first");
        assert_eq!(*backend.offers.lock().unwrap(), Offers::Released);
        backend.stage_gate.release();
        phase(&owner, Phase::Staged).await;
        assert!(owner.choose(Offers::Candidates).await.is_ok());
    }

    #[tokio::test]
    async fn the_choice_waits_while_an_update_is_about_to_be_installed() {
        let (owner, backend, _) = world(false);
        backend.hold_gate.held.store(true, Ordering::SeqCst);
        let token = staged(&owner).await;
        owner.install(&token).await.unwrap();
        assert!(owner.choose(Offers::Candidates).await.unwrap_err().contains("Cancel it first"));
        assert_eq!(*backend.offers.lock().unwrap(), Offers::Released);
    }

    #[test]
    fn newer_build_agrees_with_the_version_cases_the_daemon_reads() {
        let cases: serde_json::Value = serde_json::from_str(include_str!("../../../packages/protocol/src/version-order-cases.json")).unwrap();
        for case in cases["cases"].as_array().unwrap() {
            let (candidate, than) = (case["candidate"].as_str().unwrap(), case["than"].as_str().unwrap());
            assert_eq!(is_newer_build(than, candidate), case["newer"].as_bool().unwrap(), "{}", case["name"]);
        }
    }

    #[tokio::test]
    async fn a_canceled_download_is_tried_again_at_the_next_check_and_a_new_offer_rejects_old_presses() {
        let (owner, backend, _) = world(false);
        backend.download_gate.held.store(true, Ordering::SeqCst);
        owner.check(Asked::Person).await.unwrap();
        let offer = phase(&owner, Phase::Downloading).await;
        let canceled = owner.cancel().await.unwrap();
        assert_eq!((canceled.phase, canceled.downloaded, canceled.token), (Phase::Idle, None, None));
        backend.download_gate.held.store(false, Ordering::SeqCst);
        backend.offer("2.0.0-alpha.87", "2.0.0-alpha.87+bbbbbbbbbbbb", false);
        let next = settled_on(&owner, Asked::Schedule).await;
        assert_eq!(next.phase, Phase::Staged);
        assert_ne!(next.token, offer.token);
        assert!(owner.install(offer.token.as_deref().unwrap()).await.is_err());
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_check_downloads_and_stages_a_newer_build_on_its_own_and_holds_no_bytes() {
        let (owner, backend, restarts) = world(false);
        let staged = settled(&owner).await;
        assert_eq!(staged.phase, Phase::Staged);
        assert_eq!(staged.version.as_deref(), Some("2.0.0-alpha.86"));
        assert_eq!(staged.staged, Some(StagedBuild { build_id: "2.0.0-alpha.86+aaaaaaaaaaaa".into(), untested: false }));
        assert_eq!((staged.downloaded, staged.total), (Some(3), Some(3)));
        assert_eq!(*backend.stages.lock().unwrap(), ["2.0.0-alpha.86+aaaaaaaaaaaa"]);
        assert!(backend.installs.lock().unwrap().is_empty());
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        let wire = serde_json::to_value(&staged).unwrap();
        assert_eq!(wire["phase"], "staged");
        assert_eq!(wire["refreshedFrom"], serde_json::Value::Null);
        assert_eq!(wire["staged"], serde_json::json!({ "buildId": "2.0.0-alpha.86+aaaaaaaaaaaa", "untested": false }));
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn an_offered_build_is_downloaded_and_staged_by_a_scheduled_check_and_only_a_press_refreshes() {
        let (owner, backend, restarts) = world(false);
        let ready = settled_on(&owner, Asked::Schedule).await;
        assert_eq!((ready.phase, ready.message.as_deref()), (Phase::Staged, None));
        assert_eq!(*backend.downloads.lock().unwrap(), ["2.0.0-alpha.86+aaaaaaaaaaaa"]);
        assert_eq!(*backend.stage_ports.lock().unwrap(), [Port::Never]);
        for _ in 0..3 {
            assert_eq!(settled_on(&owner, Asked::Schedule).await.phase, Phase::Staged);
        }
        assert!(backend.holds.lock().unwrap().is_empty(), "no hold on the daemon's work before a press");
        assert!(backend.installs.lock().unwrap().is_empty());
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        owner.install(ready.token.as_deref().unwrap()).await.unwrap();
        phase(&owner, Phase::Installing).await;
        assert_eq!(*backend.holds.lock().unwrap(), [Hold::WhenIdle]);
        backend.install_gate.release();
        owner.shutdown().await.unwrap();
        assert_eq!(restarts.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn a_check_after_a_staged_build_keeps_it_and_the_same_version_with_another_digest_is_refused() {
        let (owner, backend, _) = world(false);
        let token = staged(&owner).await;
        let again = settled(&owner).await;
        assert_eq!(again.phase, Phase::Staged);
        assert_eq!(again.token.as_deref(), Some(token.as_str()));
        backend.offer("2.0.0-alpha.86", "2.0.0-alpha.86+000000000000", false);
        let refused = settled(&owner).await;
        assert_eq!(refused.phase, Phase::Staged);
        assert_eq!(refused.staged.unwrap().build_id, "2.0.0-alpha.86+aaaaaaaaaaaa");
        assert_eq!(backend.downloads.lock().unwrap().len(), 1);
        assert_eq!(backend.stages.lock().unwrap().len(), 1);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_newer_build_replaces_the_staged_one() {
        let (owner, backend, _) = world(false);
        staged(&owner).await;
        backend.offer("2.0.0-alpha.87", "2.0.0-alpha.87+bbbbbbbbbbbb", true);
        let replaced = settled(&owner).await;
        assert_eq!(replaced.phase, Phase::Staged);
        assert_eq!(replaced.version.as_deref(), Some("2.0.0-alpha.87"));
        assert_eq!(replaced.staged, Some(StagedBuild { build_id: "2.0.0-alpha.87+bbbbbbbbbbbb".into(), untested: true }));
        assert_eq!(*backend.downloads.lock().unwrap(), ["2.0.0-alpha.86+aaaaaaaaaaaa", "2.0.0-alpha.87+bbbbbbbbbbbb"]);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_failed_newer_download_says_which_failed_before_refreshing_into_an_older_version() {
        let (owner, backend, _) = world(false);
        let old = staged(&owner).await;
        backend.offer("2.0.0-alpha.87", "2.0.0-alpha.87+bbbbbbbbbbbb", false);
        *backend.refuse_download.lock().unwrap() = Some("Signature mismatch.".into());
        let kept = settled_on(&owner, Asked::Schedule).await;
        assert_eq!(kept.phase, Phase::Staged);
        assert_eq!(kept.token, Some(old));
        assert_eq!(kept.message.as_deref(), Some("Could not download alpha.87. Signature mismatch. Kept alpha.86. Trying again at 19:40."));
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_newer_build_that_fails_to_download_leaves_the_staged_one_installable() {
        let (owner, backend, _) = world(false);
        let token = staged(&owner).await;
        backend.offer("2.0.0-alpha.87", "2.0.0-alpha.87+bbbbbbbbbbbb", false);
        *backend.refuse_download.lock().unwrap() = Some("The download stalled and was stopped. Try again.".into());
        let kept = settled(&owner).await;
        assert_eq!(kept.phase, Phase::Staged, "{kept:?}");
        assert_eq!(kept.version.as_deref(), Some("2.0.0-alpha.86"));
        assert_eq!(kept.token.as_deref(), Some(token.as_str()));
        assert_eq!(kept.staged.unwrap().build_id, "2.0.0-alpha.86+aaaaaaaaaaaa");
        owner.install(&token).await.unwrap();
        phase(&owner, Phase::Installing).await;
        backend.install_gate.release();
        owner.shutdown().await.unwrap();
        assert_eq!(backend.installs.lock().unwrap()[0].0, "2.0.0-alpha.86+aaaaaaaaaaaa");
    }

    #[tokio::test]
    async fn canceling_a_newer_download_keeps_the_staged_build_on_show_throughout() {
        let (owner, backend, _) = world(false);
        let token = staged(&owner).await;
        backend.offer("2.0.0-alpha.87", "2.0.0-alpha.87+bbbbbbbbbbbb", false);
        backend.download_gate.held.store(true, Ordering::SeqCst);
        owner.check(Asked::Person).await.unwrap();
        let downloading = phase(&owner, Phase::Downloading).await;
        assert_eq!(downloading.staged.unwrap().build_id, "2.0.0-alpha.86+aaaaaaaaaaaa");
        let canceled = owner.cancel().await.unwrap();
        assert_eq!(canceled.phase, Phase::Staged);
        assert_eq!(canceled.token.as_deref(), Some(token.as_str()));
        assert_eq!(canceled.staged.unwrap().build_id, "2.0.0-alpha.86+aaaaaaaaaaaa");
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_refused_preparation_keeps_its_sentence_through_a_failed_check_and_a_canceled_one() {
        let (owner, backend, _) = world(false);
        *backend.refuse_stage.lock().unwrap() = Some("The state document is from a newer build.".into());
        let refused = settled(&owner).await;
        let sentence = "Could not prepare alpha.86: The state document is from a newer build. Trying again at 19:40.";
        assert_eq!(refused.message.as_deref(), Some(sentence));
        *backend.refuse_check.lock().unwrap() = Some("The update channel could not be reached: offline".into());
        let unreachable = settled(&owner).await;
        assert_eq!((unreachable.phase, unreachable.message.as_deref()), (Phase::Ready, Some(sentence)));
        backend.check_gate.held.store(true, Ordering::SeqCst);
        owner.check(Asked::Person).await.unwrap();
        let canceled = owner.cancel().await.unwrap();
        assert_eq!((canceled.phase, canceled.message.as_deref()), (Phase::Ready, Some(sentence)));
        backend.check_gate.release();
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_preparation_in_progress_cannot_be_canceled_or_started_twice() {
        let (owner, backend, _) = world(false);
        backend.stage_gate.held.store(true, Ordering::SeqCst);
        owner.check(Asked::Person).await.unwrap();
        phase(&owner, Phase::Staging).await;
        assert!(owner.cancel().await.is_err());
        assert!(owner.check(Asked::Person).await.is_err());
        backend.stage_gate.release();
        assert_eq!(phase(&owner, Phase::Staged).await.staged.unwrap().build_id, "2.0.0-alpha.86+aaaaaaaaaaaa");
        assert_eq!(backend.stages.lock().unwrap().len(), 1);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_refused_preparation_rests_ready_with_the_one_sentence_and_a_check_retries_it_without_downloading() {
        let (owner, backend, _) = world(false);
        *backend.refuse_stage.lock().unwrap() = Some("The state document is from a newer build.".into());
        let refused = settled(&owner).await;
        assert_eq!(refused.phase, Phase::Ready);
        assert_eq!(refused.message.as_deref(), Some("Could not prepare alpha.86: The state document is from a newer build. Trying again at 19:40."));
        assert!(refused.staged.is_none());
        assert!(owner.install(refused.token.as_deref().unwrap()).await.is_err());
        *backend.refuse_stage.lock().unwrap() = None;
        let retried = settled(&owner).await;
        assert_eq!(retried.phase, Phase::Staged);
        assert!(retried.message.is_none());
        assert_eq!(backend.downloads.lock().unwrap().len(), 1);
        assert_eq!(backend.stages.lock().unwrap().len(), 2);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_scheduled_check_retries_a_refused_preparation_and_the_line_names_the_next_try() {
        let (owner, backend, restarts) = world(false);
        *backend.refuse_stage.lock().unwrap() = Some("The running daemon's health read failed: no answer within 3 s.".into());
        let sentence = "Could not prepare alpha.86: The running daemon's health read failed: no answer within 3 s. Trying again at 19:40.";
        let refused = settled_on(&owner, Asked::Schedule).await;
        assert_eq!((refused.phase, refused.message.as_deref()), (Phase::Ready, Some(sentence)));
        let still = settled_on(&owner, Asked::Schedule).await;
        let later = "Could not prepare alpha.86: The running daemon's health read failed: no answer within 3 s. Trying again at 19:40 and 1 checks more.";
        assert_eq!((still.phase, still.message.as_deref()), (Phase::Ready, Some(later)));
        assert_eq!(backend.stages.lock().unwrap().len(), 2);
        *backend.refuse_stage.lock().unwrap() = None;
        assert!(still.staged.is_none() && backend.installs.lock().unwrap().is_empty() && backend.holds.lock().unwrap().is_empty());
        assert_eq!(restarts.load(Ordering::SeqCst), 0, "the refusing dry run keeps the build that runs");
        let waited = settled_on(&owner, Asked::Schedule).await;
        assert_eq!((waited.phase, waited.message.as_deref(), backend.stages.lock().unwrap().len()), (Phase::Ready, Some(sentence), 2), "a second refusal waits a check");
        let retried = settled_on(&owner, Asked::Schedule).await;
        assert_eq!((retried.phase, retried.message), (Phase::Staged, None));
        assert_eq!(backend.stages.lock().unwrap().len(), 3);
        assert_eq!(backend.downloads.lock().unwrap().len(), 1);
        assert_eq!(*backend.stage_ports.lock().unwrap(), [Port::Never; 3]);
        owner.shutdown().await.unwrap();
    }

    const SDK_REFUSAL: &str = "the code in /garden has type errors under the new SDK. Ask Home to review these files against the new SDK, then try the update again.";

    #[tokio::test]
    async fn a_refused_dry_run_waits_for_retry_and_only_a_retry_of_an_sdk_refusal_may_start_the_porting_agent() {
        let (owner, backend, _) = world(false);
        *backend.refuse_dry_run.lock().unwrap() = Some(SDK_REFUSAL.into());
        let refused = settled_on(&owner, Asked::Person).await;
        assert_eq!(refused.phase, Phase::Ready);
        assert_eq!(refused.message.as_deref(), Some(format!("Could not prepare alpha.86: {SDK_REFUSAL} Retry checks again, and can start an agent to port your folder to the new SDK.").as_str()));
        for _ in 0..5 {
            assert_eq!(settled_on(&owner, Asked::Schedule).await.phase, Phase::Ready);
        }
        assert_eq!(backend.stages.lock().unwrap().len(), 1, "a refusal that would refuse again is not run again by itself");
        settled_on(&owner, Asked::Person).await;
        assert_eq!(*backend.stage_ports.lock().unwrap(), [Port::Never, Port::OnSdkRefusal], "a first check never ports; Retry of the refused build may");
        *backend.refuse_dry_run.lock().unwrap() = Some("The state document is from a newer build.".into());
        let other = settled_on(&owner, Asked::Person).await;
        assert!(other.message.as_deref().is_some_and(|said| said.ends_with("Retry tries again.")), "{other:?}");
        settled_on(&owner, Asked::Person).await;
        assert_eq!(backend.stage_ports.lock().unwrap()[3], Port::Never);
        assert_eq!(backend.downloads.lock().unwrap().len(), 1);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_lasting_download_failure_is_tried_ever_more_rarely_and_a_person_can_try_at_once() {
        let (owner, backend, _) = world(false);
        *backend.refuse_download.lock().unwrap() = Some("The download passed 512 MiB and was stopped.".into());
        let mut tried = Vec::new();
        for check in 1..=16 {
            let before = backend.downloads.lock().unwrap().len();
            let state = settled_on(&owner, Asked::Schedule).await;
            assert_eq!(state.phase, Phase::Failed);
            if backend.downloads.lock().unwrap().len() > before {
                tried.push(check);
            }
        }
        assert_eq!(tried, [1, 2, 4, 8, 16]);
        settled_on(&owner, Asked::Person).await;
        assert_eq!(backend.downloads.lock().unwrap().len(), 6);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_ready_update_stays_ready_while_a_newer_one_is_refused() {
        for (refusal, tail) in [(Some(SDK_REFUSAL), " Refresh first, and alpha.87 is prepared again after."), (None, " Trying again at 19:40.")] {
            let (owner, backend, restarts) = world(false);
            let token = staged(&owner).await;
            backend.offer("2.0.0-alpha.87", "2.0.0-alpha.87+bbbbbbbbbbbb", false);
            match refusal {
                Some(words) => *backend.refuse_dry_run.lock().unwrap() = Some(words.into()),
                None => *backend.refuse_stage.lock().unwrap() = Some("The running daemon's health read failed.".into()),
            }
            let kept = settled_on(&owner, Asked::Schedule).await;
            assert_eq!((kept.phase, kept.token.as_deref()), (Phase::Staged, Some(token.as_str())), "{kept:?}");
            assert_eq!(kept.staged.as_ref().unwrap().build_id, "2.0.0-alpha.86+aaaaaaaaaaaa");
            let why = refusal.unwrap_or("The running daemon's health read failed.");
            assert_eq!(kept.message, Some(format!("Could not prepare alpha.87: {why} Kept alpha.86.{tail}")));
            if refusal.is_some() {
                settled_on(&owner, Asked::Schedule).await;
                assert_eq!(backend.downloads.lock().unwrap().len(), 2, "the refused build is not downloaded again by itself");
            }
            owner.install(&token).await.unwrap();
            phase(&owner, Phase::Installing).await;
            backend.install_gate.release();
            owner.shutdown().await.unwrap();
            assert_eq!(backend.installs.lock().unwrap()[0].0, "2.0.0-alpha.86+aaaaaaaaaaaa");
            assert_eq!(restarts.load(Ordering::SeqCst), 1);
        }
    }

    #[tokio::test]
    async fn a_refused_build_keeps_its_sentence_when_a_newer_download_is_canceled_or_the_offer_is_withdrawn() {
        let refused_alone = |backend: &Fake| *backend.refuse_dry_run.lock().unwrap() = Some("The state document is from a newer build.".into());
        let said = "Could not prepare alpha.86: The state document is from a newer build. Retry tries again.";
        let (owner, backend, _) = world(false);
        refused_alone(&backend);
        assert_eq!(settled_on(&owner, Asked::Schedule).await.message.as_deref(), Some(said));
        backend.offer("2.0.0-alpha.87", "2.0.0-alpha.87+bbbbbbbbbbbb", false);
        backend.download_gate.held.store(true, Ordering::SeqCst);
        owner.check(Asked::Schedule).await.unwrap();
        phase(&owner, Phase::Downloading).await;
        let canceled = owner.cancel().await.unwrap();
        assert_eq!((canceled.phase, canceled.message.as_deref()), (Phase::Ready, Some(said)));
        owner.shutdown().await.unwrap();

        let (owner, backend, _) = world(false);
        refused_alone(&backend);
        settled_on(&owner, Asked::Schedule).await;
        backend.withdrawn.store(true, Ordering::SeqCst);
        let withdrawn = settled_on(&owner, Asked::Schedule).await;
        assert_eq!((withdrawn.phase, withdrawn.message.as_deref()), (Phase::Ready, Some(said)));
        let wire = serde_json::to_value(&withdrawn).unwrap();
        assert!(wire["message"].is_string(), "a ready row always carries its words");
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn once_the_kept_build_is_gone_the_row_no_longer_says_it_is_kept() {
        let (owner, backend, _) = world(false);
        let token = staged(&owner).await;
        backend.offer("2.0.0-alpha.87", "2.0.0-alpha.87+bbbbbbbbbbbb", false);
        *backend.refuse_dry_run.lock().unwrap() = Some(SDK_REFUSAL.into());
        assert!(settled_on(&owner, Asked::Schedule).await.message.unwrap().contains("Kept alpha.86. Refresh first"));
        *backend.refuse_install.lock().unwrap() = Some("Calendar no longer type-checks.".into());
        owner.install(&token).await.unwrap();
        backend.install_gate.release();
        let refused = until(&owner, |state| state.phase == Phase::Failed).await;
        assert_eq!(refused.message.as_deref(), Some("Calendar no longer type-checks."));
        let after = settled_on(&owner, Asked::Schedule).await;
        let said = after.message.unwrap();
        assert!(!said.contains("Kept") && said.ends_with("Retry checks again, and can start an agent to port your folder to the new SDK."), "{said}");
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_canceled_download_waits_until_a_person_asks_again() {
        let (owner, backend, _) = world(false);
        backend.download_gate.held.store(true, Ordering::SeqCst);
        owner.check(Asked::Schedule).await.unwrap();
        phase(&owner, Phase::Downloading).await;
        assert_eq!(owner.cancel().await.unwrap().phase, Phase::Idle);
        backend.download_gate.held.store(false, Ordering::SeqCst);
        for _ in 0..3 {
            let state = settled_on(&owner, Asked::Schedule).await;
            assert_eq!((state.phase, state.message), (Phase::Idle, None));
        }
        assert_eq!(backend.downloads.lock().unwrap().len(), 1);
        assert_eq!(settled_on(&owner, Asked::Person).await.phase, Phase::Staged);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn the_build_a_refresh_replaced_is_named_until_the_new_daemon_answers_with_this_build() {
        let backend = world(false).1;
        *backend.refreshed.lock().unwrap() = Some("1.0.0-alpha.9+aaaaaaaaaaaa".into());
        let heard = Arc::new(Mutex::new(Vec::new()));
        let told = heard.clone();
        let owner = Updater::new("1.0.0".into(), None, backend, None, Arc::new(move |view: Snapshot| told.lock().unwrap().push(view.refreshed_from)), Arc::new(|| {}), Arc::new(|_| None));
        assert_eq!(owner.read().unwrap().refreshed_from.as_deref(), Some("1.0.0-alpha.9+aaaaaaaaaaaa"));
        assert_eq!(owner.settle_refresh().unwrap().refreshed_from, None);
        owner.settle_refresh().unwrap();
        assert_eq!(*heard.lock().unwrap(), [None], "said once");
    }

    #[tokio::test]
    async fn a_refused_preparation_with_no_check_planned_names_no_time() {
        let backend = world(false).1;
        let owner = Updater::new("1.0.0".into(), None, backend.clone(), None, Arc::new(|_| {}), Arc::new(|| {}), Arc::new(|_| None));
        *backend.refuse_stage.lock().unwrap() = Some("The state document is from a newer build.".into());
        assert_eq!(settled(&owner).await.message.as_deref(), Some("Could not prepare alpha.86: The state document is from a newer build."));
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_scheduled_check_that_fails_says_nothing_and_a_failed_download_says_so_once_and_retries_at_the_next_check() {
        let (owner, backend, restarts) = world(false);
        *backend.refuse_check.lock().unwrap() = Some("The update channel could not be reached: offline".into());
        let unreachable = settled_on(&owner, Asked::Schedule).await;
        assert_eq!((unreachable.phase, unreachable.message), (Phase::Idle, None));
        *backend.refuse_check.lock().unwrap() = None;
        *backend.refuse_download.lock().unwrap() = Some("The download stalled and was stopped.".into());
        let stalled = settled_on(&owner, Asked::Schedule).await;
        let said = "Could not download alpha.86. The download stalled and was stopped. Trying again at 19:40.";
        assert_eq!((stalled.phase, stalled.message.as_deref(), stalled.token), (Phase::Failed, Some(said), None));
        assert_eq!(stalled.version.as_deref(), Some("2.0.0-alpha.86"));
        let again = settled_on(&owner, Asked::Schedule).await;
        assert_eq!((again.phase, again.message.as_deref()), (Phase::Failed, Some("Could not download alpha.86. The download stalled and was stopped. Trying again at 19:40 and 1 checks more.")), "one line, replaced, never a second one");
        assert_eq!(backend.downloads.lock().unwrap().len(), 2);
        *backend.refuse_download.lock().unwrap() = None;
        assert_eq!(settled_on(&owner, Asked::Schedule).await.message.as_deref(), Some(said), "the third check waits");
        assert_eq!(backend.downloads.lock().unwrap().len(), 2);
        let retried = settled_on(&owner, Asked::Schedule).await;
        assert_eq!((retried.phase, retried.message), (Phase::Staged, None));
        assert_eq!(backend.downloads.lock().unwrap().len(), 3);
        assert!(backend.holds.lock().unwrap().is_empty() && backend.installs.lock().unwrap().is_empty());
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_failed_check_a_person_asked_for_says_why() {
        let (owner, backend, _) = world(false);
        *backend.refuse_download.lock().unwrap() = Some("The download stalled and was stopped.".into());
        let asked = settled(&owner).await;
        assert_eq!((asked.phase, asked.message.as_deref()), (Phase::Failed, Some("Could not download alpha.86. The download stalled and was stopped. Trying again at 19:40.")));
        assert_eq!((asked.version.as_deref(), asked.token), (Some("2.0.0-alpha.86"), None));
        *backend.refuse_check.lock().unwrap() = Some("Offline".into());
        let failed_check = settled(&owner).await;
        assert_eq!((failed_check.phase, failed_check.version, failed_check.message.as_deref()), (Phase::Failed, None, Some("Offline")));
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn concurrent_checks_are_refused_and_cancel_joins() {
        let (owner, backend, _) = world(false);
        backend.check_gate.held.store(true, Ordering::SeqCst);
        owner.check(Asked::Person).await.unwrap();
        assert!(owner.check(Asked::Person).await.is_err());
        let idle = owner.cancel().await.unwrap();
        assert_eq!(idle.phase, Phase::Idle);
        backend.check_gate.release();
        tokio::task::yield_now().await;
        assert_eq!(owner.read().unwrap(), idle);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn canceling_a_download_fences_late_progress_and_stages_nothing() {
        let (owner, backend, _) = world(false);
        backend.download_gate.held.store(true, Ordering::SeqCst);
        owner.check(Asked::Person).await.unwrap();
        phase(&owner, Phase::Downloading).await;
        while backend.progress.lock().unwrap().is_none() {
            tokio::task::yield_now().await;
        }
        let progress = backend.progress.lock().unwrap().clone().unwrap();
        progress(2, Some(3));
        assert_eq!(owner.read().unwrap().downloaded, Some(2));
        let canceled = owner.cancel().await.unwrap();
        assert_eq!(canceled.phase, Phase::Idle);
        progress(3, Some(3));
        assert_eq!(owner.read().unwrap(), canceled);
        assert!(backend.stages.lock().unwrap().is_empty());
        owner.shutdown().await.unwrap();
    }

    async fn rested_after_waiting(owner: &Arc<Updater<Fake>>) -> Snapshot {
        until(owner, |state| state.phase != Phase::Waiting).await
    }

    #[tokio::test]
    async fn a_refused_hold_keeps_the_staged_build_for_retry_and_says_why() {
        let (owner, backend, restarts) = world(false);
        let token = staged(&owner).await;
        backend.refuse_preflight.store(true, Ordering::SeqCst);
        assert_eq!(owner.install(&token).await.unwrap().phase, Phase::Waiting);
        let refused = rested_after_waiting(&owner).await;
        assert_eq!(refused.token.as_deref(), Some(token.as_str()));
        assert_eq!(refused.phase, Phase::Staged);
        assert!(refused.message.unwrap().contains("active conversation"));
        assert!(backend.installs.lock().unwrap().is_empty());
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        backend.refuse_preflight.store(false, Ordering::SeqCst);
        owner.install(&token).await.unwrap();
        backend.install_gate.release();
        while restarts.load(Ordering::SeqCst) == 0 { tokio::task::yield_now().await; }
        assert_eq!(
            *backend.installs.lock().unwrap(),
            [("2.0.0-alpha.86+aaaaaaaaaaaa".to_string(), PathBuf::from("/staged/2.0.0-alpha.86+aaaaaaaaaaaa/Tend.app.tar.gz"))]
        );
    }

    #[tokio::test]
    async fn switch_now_closes_the_waiting_hold_and_installs_under_a_forced_one() {
        let (owner, backend, restarts) = world(false);
        let token = staged(&owner).await;
        assert!(owner.switch_now().await.unwrap_err().contains("waits"));
        backend.hold_gate.held.store(true, Ordering::SeqCst);
        *backend.hold_waits.lock().unwrap() = Some(Waiting { conversations: 1, remote: 0, deploy: None });
        owner.install(&token).await.unwrap();
        let waiting = until(&owner, |state| state.waiting.is_some()).await;
        assert_eq!(waiting.phase, Phase::Waiting);
        *backend.hold_waits.lock().unwrap() = None;
        let switched = owner.switch_now().await.unwrap();
        assert_eq!(switched.phase, Phase::Waiting);
        assert_eq!(switched.waiting, None);
        backend.install_gate.release();
        while restarts.load(Ordering::SeqCst) == 0 { tokio::task::yield_now().await; }
        assert_eq!(*backend.holds.lock().unwrap(), [Hold::WhenIdle, Hold::Forced]);
        assert_eq!(backend.installs.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn the_owner_names_the_build_it_kept() {
        let backend = world(false).1;
        let owner = Updater::new("2.0.0-alpha.86".into(), Some("2.0.0-alpha.85".into()), backend, None, Arc::new(|_| {}), Arc::new(|| {}), Arc::new(|_| None));
        assert_eq!(owner.read().unwrap().kept.as_deref(), Some("2.0.0-alpha.85"));
        let serialized = serde_json::to_value(owner.read().unwrap()).unwrap();
        assert_eq!(serialized["kept"], "2.0.0-alpha.85");
    }

    #[tokio::test]
    async fn a_hold_that_waits_says_what_it_waits_for_and_installs_once_ready() {
        let (owner, backend, restarts) = world(false);
        let token = staged(&owner).await;
        backend.hold_gate.held.store(true, Ordering::SeqCst);
        let reason = Waiting { conversations: 1, remote: 0, deploy: Some("dev-ferns".into()) };
        *backend.hold_waits.lock().unwrap() = Some(reason.clone());
        let pressed = owner.install(&token).await.unwrap();
        assert_eq!(pressed.phase, Phase::Waiting);
        assert_eq!(pressed.staged.as_ref().unwrap().build_id, "2.0.0-alpha.86+aaaaaaaaaaaa");
        let waiting = until(&owner, |state| state.waiting.is_some()).await;
        assert_eq!(waiting.waiting, Some(reason));
        assert!(owner.check(Asked::Schedule).await.unwrap_err().contains("already active"));
        assert!(owner.install(&token).await.is_err());
        assert!(backend.installs.lock().unwrap().is_empty());
        backend.hold_gate.release();
        let installing = phase(&owner, Phase::Installing).await;
        assert_eq!(installing.waiting, None);
        backend.install_gate.release();
        while restarts.load(Ordering::SeqCst) == 0 { tokio::task::yield_now().await; }
        assert_eq!(backend.installs.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn a_hold_the_daemon_ends_before_ready_is_checked_again_not_failed() {
        let (owner, backend, restarts) = world(false);
        let token = staged(&owner).await;
        let checks = backend.checks.load(Ordering::SeqCst);
        backend.recheck_hold.store(true, Ordering::SeqCst);
        owner.install(&token).await.unwrap();
        let rested = rested_after_waiting(&owner).await;
        assert_eq!(rested.phase, Phase::Staged);
        assert_eq!(rested.message, None);
        assert_eq!(rested.token.as_deref(), Some(token.as_str()));
        tokio::time::timeout(std::time::Duration::from_secs(2), async {
            while backend.checks.load(Ordering::SeqCst) == checks {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        let again = settled_on(&owner, Asked::Schedule).await;
        assert_eq!(again.phase, Phase::Staged);
        assert!(backend.installs.lock().unwrap().is_empty());
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn canceling_a_wait_keeps_the_staged_build_and_installs_nothing() {
        let (owner, backend, restarts) = world(false);
        let token = staged(&owner).await;
        backend.hold_gate.held.store(true, Ordering::SeqCst);
        owner.install(&token).await.unwrap();
        let canceled = owner.cancel().await.unwrap();
        assert_eq!(canceled.phase, Phase::Staged);
        assert_eq!(canceled.token.as_deref(), Some(token.as_str()));
        backend.hold_gate.release();
        tokio::task::yield_now().await;
        assert!(backend.installs.lock().unwrap().is_empty());
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        backend.hold_gate.held.store(false, Ordering::SeqCst);
        owner.install(&token).await.unwrap();
        backend.install_gate.release();
        while restarts.load(Ordering::SeqCst) == 0 { tokio::task::yield_now().await; }
    }

    #[tokio::test]
    async fn install_consumes_the_staged_token_once_and_success_requests_one_restart() {
        let (owner, backend, restarts) = world(false);
        let token = staged(&owner).await;
        assert!(owner.install("wrong").await.is_err());
        owner.install(&token).await.unwrap();
        assert!(owner.install(&token).await.is_err());
        phase(&owner, Phase::Installing).await;
        assert!(owner.cancel().await.is_err());
        backend.install_gate.release();
        owner.shutdown().await.unwrap();
        assert_eq!(backend.installs.lock().unwrap().len(), 1);
        assert_eq!(restarts.load(Ordering::SeqCst), 1);
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 0);
        drop(owner);
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn failed_install_is_terminal_and_cannot_reacquire_a_retry_token() {
        let (owner, backend, restarts) = world(true);
        let token = staged(&owner).await;
        owner.install(&token).await.unwrap();
        backend.install_gate.release();
        let failed = phase(&owner, Phase::Incomplete).await;
        assert!(failed.message.unwrap().contains("may be incomplete"));
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 1);
        assert!(failed.token.is_none());
        assert!(owner.install(&token).await.is_err());
        assert!(owner.check(Asked::Person).await.unwrap_err().contains("did not finish"));
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        owner.shutdown().await.unwrap();
    }

    #[tokio::test]
    async fn a_failed_handoff_retains_the_socket_permit_and_does_not_restart() {
        let (owner, backend, restarts) = world(false);
        let token = staged(&owner).await;
        backend.refuse_commit.store(true, Ordering::SeqCst);
        owner.install(&token).await.unwrap();
        backend.install_gate.release();
        let failed = phase(&owner, Phase::Incomplete).await;
        assert!(failed.message.unwrap().contains("handoff refused"));
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 0);
        drop(owner);
        assert_eq!(backend.permit_drops.load(Ordering::SeqCst), 1);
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
                owner.check(Asked::Person).await.unwrap();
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
                    Phase::Staged
                };
                state.install_entered = install;
            }
            *owner.task.lock().await = Some(worker);
            let first_owner = owner.clone();
            let first = tokio::spawn(async move {
                if install {
                    first_owner.shutdown().await
                } else {
                    first_owner.check(Asked::Person).await.map(|_| ())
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
                    retry_owner.check(Asked::Person).await.map(|_| ())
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
