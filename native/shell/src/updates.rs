use crate::builds::{Builds, builds_of};
use crate::door::Door;
use crate::update_checks::{Planned, Sleep, UPDATE_CHECK_SOCKET, next_planned, real_sleep, start_checks};
use crate::update_port::{Ported, port, ports};
use crate::update_hold::{HOLD_KEEPALIVE, UpdatePermit, hold_when_idle};
use crate::update_stager::{Behind, HEALTH_BOUND, MIB, StageIo, Stager, build_document, is_build_identity, layout_of, running_build_id, system_stage_io};
use crate::update_choice::{Choice, Offers, Standing};
use crate::updater::{ARTIFACT_CAP, Asked, Backend, Build, Checked, Download, Hold, Holding, InstallFailure, Installing, NextCheck, Phase, Preparing, Progress, Snapshot, StageFailure, Updater, Waited, Work, commits_in, is_newer_build};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

pub const UPDATE_STATE_EVENT: &str = "tend://update-state";
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const CANDIDATE_SEARCH: Duration = Duration::from_secs(60);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const DOWNLOAD_IDLE: Duration = Duration::from_secs(30);
const PROGRESS_EVERY: Duration = Duration::from_millis(200);
const PROGRESS_BYTES: u64 = 1024 * 1024;

pub struct UpdatesState<R: Runtime = tauri::Wry> {
    pub owner: Arc<Updater<PluginBackend<R>>>,
}

pub struct BuildsState {
    behind: Behind,
    window: Result<String, String>,
    socket: PathBuf,
}

pub struct PluginBackend<R: Runtime = tauri::Wry> {
    app: AppHandle<R>,
    running_build_id: String,
    stager: Result<Arc<Stager>, String>,
    choice: Choice,
    releases: Option<Releases>,
    door: Door,
    sleep: Sleep,
}

pub fn build_of(notes: &str) -> Option<Build> {
    let mut words = notes.split_whitespace();
    let id = words.next().filter(|id| is_build_identity(id))?;
    let untested = match words.next() {
        None => false,
        Some("untested") => true,
        Some(_) => return None,
    };
    words.next().is_none().then(|| Build { id: id.to_owned(), untested })
}

fn offered(running: &str, data: Option<&str>, current: &semver::Version, version: &semver::Version, notes: Option<&str>) -> bool {
    let same_version = version == current && running.split('+').next() == Some(current.to_string().as_str());
    (version > current || same_version)
        && notes.and_then(build_of).is_some_and(|build| {
            build.id.split('+').next() == Some(version.to_string().as_str())
                && is_newer_build(running, &build.id)
                && data.is_none_or(|data| !is_newer_build(&build.id, data))
        })
}

const BUILD_KEY: &str = "<key>TendBuild</key>";

pub fn window_build(application: &Path) -> Result<String, String> {
    let plist = application.join("Contents").join("Info.plist");
    let unread = || format!("{} names no build of Tend.", plist.display());
    let text = std::fs::read_to_string(&plist).map_err(|error| format!("{} could not be read: {error}", plist.display()))?;
    let (_, after) = text.split_once(BUILD_KEY).ok_or_else(unread)?;
    let value = after.trim_start().strip_prefix("<string>").ok_or_else(unread)?;
    let build = value.split_once("</string>").ok_or_else(unread)?.0.trim();
    if is_build_identity(build) { Ok(build.to_owned()) } else { Err(unread()) }
}

pub fn linux_window_build(application: &Path) -> Result<String, String> {
    build_document(application).map(|document| document.build)
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Releases {
    list: String,
    downloads: String,
    pages: String,
    search: Duration,
}

fn github_releases(config: &tauri::Config) -> Option<Releases> {
    let endpoints = config.plugins.0.get("updater")?.get("endpoints")?.as_array()?;
    let [endpoint] = endpoints.as_slice() else { return None };
    let repo = endpoint.as_str()?.strip_prefix("https://github.com/")?.strip_suffix("/releases/latest/download/latest.json")?;
    let (owner, name) = repo.split_once('/')?;
    let valid = |part: &str| !matches!(part, "" | "." | "..") && part.bytes().all(|c| c.is_ascii_alphanumeric() || b"-._".contains(&c));
    (valid(owner) && valid(name)).then(|| Releases {
        list: format!("https://api.github.com/repos/{repo}/releases?per_page=30"),
        downloads: format!("https://github.com/{repo}/releases/download"),
        pages: format!("https://github.com/{repo}/releases/tag"),
        search: CANDIDATE_SEARCH,
    })
}

#[derive(serde::Deserialize)]
struct Listed {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    draft: bool,
    created_at: String,
}

impl Listed {
    fn commits(&self) -> Option<u64> {
        self.name.as_deref()?.rsplit_once(", commit ")?.1.strip_suffix(" on main")?.parse().ok()
    }
}

async fn listed(url: &str) -> Result<Vec<Listed>, String> {
    let unread = |error: reqwest::Error| format!("The list of versions could not be reached: {}", error.without_url());
    let client = reqwest::Client::builder()
        .user_agent("Tend updater")
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(unread)?;
    let response = client.get(url).send().await.map_err(unread)?;
    if response.status() != reqwest::StatusCode::OK {
        return Err(format!("The list of versions could not be read (HTTP {}). Try checking again later.", response.status().as_u16()));
    }
    response.json().await.map_err(unread)
}

/// A candidate's title counts its commits on main. The date only decides between titles without a count.
fn newest_candidates(list: Vec<Listed>, running: &str) -> Vec<String> {
    let named = |tag: &str| tag.strip_prefix("candidate-").is_some_and(|id| id.len() == 8 && id.bytes().all(|byte| byte.is_ascii_hexdigit()));
    let here = commits_in(running);
    let ahead = |one: &Listed| match (one.commits(), here) {
        (Some(listed), Some(here)) => listed > here,
        _ => true,
    };
    let mut candidates: Vec<Listed> = list.into_iter().filter(|one| !one.draft && named(&one.tag_name) && ahead(one)).collect();
    candidates.sort_by(|one, other| other.commits().cmp(&one.commits()).then_with(|| other.created_at.cmp(&one.created_at)));
    candidates.into_iter().map(|one| one.tag_name).collect()
}

fn newer_of<A>(released: Result<Option<Checked<A>>, String>, candidate: Result<Option<Checked<A>>, String>) -> Result<Option<Checked<A>>, String> {
    match (released, candidate) {
        (Ok(Some(released)), Ok(Some(candidate))) if is_newer_build(&released.build.id, &candidate.build.id) => Ok(Some(candidate)),
        (Ok(Some(released)), _) => Ok(Some(released)),
        (_, Ok(Some(candidate))) => Ok(Some(candidate)),
        (Err(why), _) | (_, Err(why)) => Err(why),
        (Ok(None), Ok(None)) => Ok(None),
    }
}

fn words(error: tauri_plugin_updater::Error) -> String {
    match error {
        tauri_plugin_updater::Error::ReleaseNotFound => {
            "Tend couldn’t read the update manifest. Try checking again later.".into()
        }
        tauri_plugin_updater::Error::Network(detail) => format!("The update channel could not be reached: {detail}"),
        tauri_plugin_updater::Error::Reqwest(detail) => format!("The update channel could not be reached: {detail}"),
        tauri_plugin_updater::Error::TargetNotFound(target) => {
            format!("The release has no download for this build ({target}).")
        }
        tauri_plugin_updater::Error::TargetsNotFound(targets) => {
            format!("The release has no download for this build ({}).", targets.join(", "))
        }
        tauri_plugin_updater::Error::Minisign(_) => {
            "The download failed its signature check and was discarded.".into()
        }
        other => other.to_string(),
    }
}

fn blocking<T: Send + 'static>(stopped: &'static str, work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Work<T> {
    Box::pin(async move {
        tauri::async_runtime::spawn_blocking(work)
            .await
            .map_err(|error| format!("{stopped}: {error}"))?
    })
}

struct Feed<R: Runtime> {
    app: AppHandle<R>,
    running: String,
    data: Option<String>,
    executable: PathBuf,
    choice: Choice,
    sleep: Sleep,
}

impl<R: Runtime> Feed<R> {
    async fn candidate(&self, releases: &Releases) -> Result<Option<Checked<Update>>, String> {
        let search = async {
            let mut first = None;
            for tag in newest_candidates(listed(&releases.list).await?, &self.running) {
                let found = self.read(Some(format!("{}/{tag}/latest.json", releases.downloads)), Standing::Candidate).await;
                if let Ok(Some(checked)) = found {
                    return Ok(Some(Checked { page: Some(format!("{}/{tag}", releases.pages)), ..checked }));
                }
                first.get_or_insert(found);
            }
            first.unwrap_or(Ok(None))
        };
        tokio::select! {
            biased;
            found = search => found,
            () = (self.sleep)(releases.search) => Err("The candidates could not all be read in time. Try checking again later.".into()),
        }
    }

    async fn read(&self, address: Option<String>, standing: Standing) -> Result<Option<Checked<Update>>, String> {
        let (running, data) = (self.running.clone(), self.data.clone());
        let named = Arc::new(Mutex::new(None));
        let heard = named.clone();
        let mut builder = self
            .app
            .updater_builder()
            .timeout(CHECK_TIMEOUT)
            .version_comparator(move |current, release| {
                if let Ok(mut heard) = heard.lock() {
                    *heard = release.notes.as_deref().and_then(build_of);
                }
                offered(&running, data.as_deref(), &current, &release.version, release.notes.as_deref())
            })
            .executable_path(&self.executable);
        if let Some(address) = address {
            let address = address.parse().map_err(|error| format!("The candidate's address could not be read: {error}"))?;
            builder = builder.endpoints(vec![address]).map_err(words)?;
        }
        let found = builder.build().map_err(words)?.check().await.map_err(words)?;
        if standing == Standing::Released
            && let Ok(Some(build)) = named.lock().map(|named| named.clone())
        {
            self.choice.heard_released(&build.id, &self.running);
        }
        let Some(update) = found else { return Ok(None) };
        let build = update.body.as_deref().and_then(build_of).ok_or_else(|| "The update channel named no build.".to_string())?;
        Ok(Some(Checked {
            version: update.version.clone(),
            notes: update.body.clone().filter(|notes| !notes.trim().is_empty()),
            build,
            standing,
            page: None,
            artifact: update,
        }))
    }
}

impl<R: Runtime> Backend for PluginBackend<R> {
    type Artifact = Update;
    type InstallPermit = UpdatePermit;

    fn check(&self) -> Work<Option<Checked<Update>>> {
        let app = self.app.clone();
        let stager = self.stager.clone();
        let running = self.running_build_id.clone();
        let choice = self.choice.clone();
        let releases = self.releases.clone();
        let sleep = self.sleep.clone();
        Box::pin(async move {
            let (executable, data) = blocking("The update prerequisites could not be checked", move || {
                let stager = stager?;
                let data = stager.behind();
                stager.check_restart_with(data.is_some())?;
                Ok((stager.layout.executable.clone(), data))
            }).await?;
            let feed = Feed { app, running, data, executable, choice: choice.clone(), sleep };
            let released = feed.read(None, Standing::Released).await;
            let (Offers::Candidates, Some(releases)) = (choice.offers(), releases) else { return released };
            newer_of(released, feed.candidate(&releases).await)
        })
    }

    fn download(&self, artifact: Arc<Update>, build: Build, progress: Progress) -> Work<Download> {
        let stager = self.stager.clone();
        Box::pin(async move {
            let stager = stager?;
            let mut update = (*artifact).clone();
            update.timeout = Some(DOWNLOAD_TIMEOUT);
            let downloaded = Arc::new(AtomicU64::new(0));
            let last_progress = Arc::new(Mutex::new(Instant::now()));
            let counted = downloaded.clone();
            let ticked = last_progress.clone();
            let mut announced = (Instant::now(), 0u64);
            let receive = update.download(
                move |chunk, total| {
                    let so_far = counted.fetch_add(chunk as u64, Ordering::SeqCst) + chunk as u64;
                    if let Ok(mut at) = ticked.lock() {
                        *at = Instant::now();
                    }
                    let due = announced.0.elapsed() >= PROGRESS_EVERY || so_far - announced.1 >= PROGRESS_BYTES;
                    if due || total.is_some_and(|total| so_far >= total) {
                        announced = (Instant::now(), so_far);
                        progress(so_far, total);
                    }
                },
                || {},
            );
            let watchdog = async {
                loop {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    if downloaded.load(Ordering::SeqCst) > ARTIFACT_CAP {
                        return format!("The download passed {} MiB and was stopped.", ARTIFACT_CAP / MIB);
                    }
                    let idle = last_progress.lock().map(|at| at.elapsed()).unwrap_or(Duration::ZERO);
                    if idle > DOWNLOAD_IDLE {
                        return "The download stalled and was stopped.".into();
                    }
                }
            };
            let bytes = tokio::select! {
                received = receive => received.map_err(words)?,
                stopped = watchdog => return Err(stopped),
            };
            if bytes.len() as u64 > ARTIFACT_CAP {
                return Err(format!("The download passed {} MiB and was stopped.", ARTIFACT_CAP / MIB));
            }
            let version = update.version.clone();
            blocking("The download could not be kept", move || stager.write_download(&build, &version, &bytes)).await
        })
    }

    fn stage(&self, build: Build, download: Download, asked: Asked) -> Preparing {
        let stager = self.stager.clone();
        let door = self.door.clone();
        Box::pin(async move {
            let staged = staged_on(stager.clone(), build.clone(), download.clone()).await;
            let Err(StageFailure::Refused(why)) = &staged else { return staged };
            if !ports(asked, why) {
                return staged;
            }
            match port(&door, &build.id).await {
                Ported::Again => staged_on(stager, build, download).await,
                Ported::Stays(words) => Err(StageFailure::Refused(format!("{words} {why}"))),
            }
        })
    }

    fn prepare_install(&self, hold: Hold, waited: Waited) -> Holding<UpdatePermit> {
        if self.stager.as_ref().is_ok_and(|stager| stager.is_behind()) {
            return Box::pin(async { Ok(UpdatePermit::NoDaemon) });
        }
        let held = hold_when_idle(self.door.clone(), hold, HOLD_KEEPALIVE, waited);
        Box::pin(async move { held.await.map(UpdatePermit::Daemon) })
    }

    fn install(&self, artifact: Arc<Update>, build: Build, download: Download, permit: UpdatePermit) -> Installing<UpdatePermit> {
        let stager = self.stager.clone();
        Box::pin(async move {
            tauri::async_runtime::spawn_blocking(move || {
                let stager = stager.map_err(InstallFailure::Untouched)?;
                stager.check_restart().map_err(InstallFailure::Untouched)?;
                stager.install(&build, &download, |bytes| artifact.install(bytes).map_err(words))?;
                Ok(permit)
            })
            .await
            .map_err(|error| InstallFailure::Incomplete(format!("The installer task stopped: {error}")))?
        })
    }

    fn commit_install(&self, permit: &UpdatePermit) -> Work<()> {
        permit.commit()
    }

    fn offers(&self) -> Offers {
        self.choice.offers()
    }

    fn choose(&self, offers: Offers) -> Result<(), String> {
        self.choice.choose(offers)
    }

    fn drop_staged(&self) -> Work<()> {
        let stager = self.stager.clone();
        blocking("The dropped update could not be removed", move || stager?.drop_staged())
    }

    fn running(&self) -> Standing {
        self.choice.standing(&self.running_build_id)
    }

    fn running_build(&self) -> String {
        self.running_build_id.clone()
    }
}

async fn staged_on(stager: Result<Arc<Stager>, String>, build: Build, download: Download) -> Result<PathBuf, StageFailure> {
    tauri::async_runtime::spawn_blocking(move || stager.map_err(StageFailure::Refused)?.stage(&build, &download))
        .await
        .map_err(|error| StageFailure::Refused(format!("The preparation stopped: {error}")))?
}

pub fn unavailable_reason(config: &tauri::Config, executable: &std::path::Path) -> Option<String> {
    let updater = config.plugins.0.get("updater");
    let pubkey = updater.and_then(|plugin| plugin.get("pubkey")).and_then(|value| value.as_str()).unwrap_or("");
    let endpoints = updater.and_then(|plugin| plugin.get("endpoints")).and_then(|value| value.as_array()).map(Vec::len).unwrap_or(0);
    if pubkey.trim().is_empty() || endpoints == 0 {
        return Some("This build has no update channel.".into());
    }
    if crate::platform::is_translocated(executable) {
        return Some("Move Tend to the Applications folder first, then check for updates.".into());
    }
    None
}


pub fn install_updates(app: &AppHandle, door: Door, data: &Path, behind: Behind) {
    let layout = layout_of(data, std::env::current_exe());
    let running = layout.as_ref().map_err(String::clone).and_then(|layout| layout.shape.own_build(&layout.application));
    app.manage(BuildsState { behind: behind.clone(), window: running.clone(), socket: door.socket.clone() });
    let stager = layout.and_then(crate::platform::self_updating).map(|layout| Stager::new(layout, StageIo { behind, ..system_stage_io(door.socket.clone()) }));
    let planned = Planned::default();
    let owner = install_updates_on(app, stager, running, Choice::in_folder(data), door, next_planned(planned.clone()));
    if owner.read().is_ok_and(|snapshot| snapshot.phase != Phase::Unavailable) {
        start_checks(owner, data.join(UPDATE_CHECK_SOCKET), planned);
    }
}

fn install_updates_on<R: Runtime>(app: &AppHandle<R>, stager: Result<Stager, String>, running: Result<String, String>, choice: Choice, door: Door, next_check: NextCheck) -> Arc<Updater<PluginBackend<R>>> {
    let (stager, running_build_id, unavailable) = match (stager, running) {
        (Ok(stager), Ok(running)) => {
            let unavailable = unavailable_reason(app.config(), &stager.layout.executable);
            (Ok(Arc::new(stager)), running, unavailable)
        }
        (Err(sentence), _) | (Ok(_), Err(sentence)) => (Err(sentence.clone()), String::new(), Some(sentence)),
    };
    let announcer = app.clone();
    let restarter = app.clone();
    let current = app.package_info().version.to_string();
    let kept = stager.as_ref().ok().and_then(|stager| stager.kept(&running_build_id));
    let owner = Updater::new(
        current,
        kept,
        Arc::new(PluginBackend { app: app.clone(), running_build_id, stager, choice, releases: github_releases(app.config()), door, sleep: real_sleep() }),
        unavailable,
        Arc::new(move |snapshot: Snapshot| {
            if let Err(error) = announcer.emit(UPDATE_STATE_EVENT, snapshot) {
                eprintln!("[tend] the update state could not be announced: {error}");
            }
        }),
        Arc::new(move || crate::platform::restart(&restarter)),
        next_check,
    );
    app.manage(UpdatesState { owner: owner.clone() });
    owner
}

fn owner(app: &AppHandle) -> Arc<Updater<PluginBackend>> {
    app.state::<UpdatesState>().owner.clone()
}

#[tauri::command]
pub async fn native_builds(app: AppHandle) -> Result<Builds, String> {
    let held = app.state::<BuildsState>();
    let (behind, window, socket) = (held.behind.clone(), held.window.clone(), held.socket.clone());
    tauri::async_runtime::spawn_blocking(move || builds_of(window.as_deref().map_err(String::as_str), behind(), || running_build_id(&socket, HEALTH_BOUND)))
        .await
        .map_err(|error| format!("The builds could not be compared: {error}"))
}

#[tauri::command]
pub fn native_restart(app: AppHandle) {
    crate::platform::restart(&app);
}

#[tauri::command]
pub fn native_update_state(app: AppHandle) -> Result<Snapshot, String> {
    owner(&app).read()
}

#[tauri::command]
pub async fn native_update_check(app: AppHandle) -> Result<Snapshot, String> {
    owner(&app).check(Asked::Person).await
}

#[tauri::command]
pub async fn native_update_choose(app: AppHandle, offers: Offers) -> Result<Snapshot, String> {
    owner(&app).choose(offers).await
}

#[tauri::command]
pub async fn native_update_prepare(app: AppHandle, token: String, step: crate::updater::Preparation) -> Result<Snapshot, String> {
    owner(&app).prepare_update(&token, step).await
}

#[tauri::command]
pub async fn native_update_install(app: AppHandle, token: String) -> Result<Snapshot, String> {
    owner(&app).install(&token).await
}

#[tauri::command]
pub async fn native_update_cancel(app: AppHandle) -> Result<Snapshot, String> {
    owner(&app).cancel().await
}

#[tauri::command]
pub async fn native_update_switch_now(app: AppHandle) -> Result<Snapshot, String> {
    owner(&app).switch_now().await
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::*;
    use crate::update_stager::fixture::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::path::Path;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn the_channel_offers_only_a_build_newer_than_the_running_one() {
        let version = |text: &str| semver::Version::parse(text).unwrap();
        let current = version("0.0.1-alpha.89");
        let next = version("0.0.1-alpha.90");
        assert!(offered(RUNNING_ID, None, &current, &next, Some(STAGED_ID)));
        assert!(offered(RUNNING_ID, None, &current, &next, Some("0.0.1-alpha.90+cccccccccccc untested")));
        assert_eq!(build_of("0.0.1-alpha.90+cccccccccccc untested"), Some(Build { id: STAGED_ID.into(), untested: true }));
        assert!(!offered(RUNNING_ID, None, &current, &next, None));
        assert!(!offered(RUNNING_ID, None, &current, &next, Some("What changed")));
        assert!(!offered(RUNNING_ID, None, &current, &next, Some("0.0.1-alpha.91+cccccccccccc")));
        assert!(!offered(RUNNING_ID, None, &current, &next, Some("0.0.1-alpha.90+cccccccccccc tested")));
        assert!(!offered("0.0.1-alpha.90+aaaaaaaaaaaa", None, &current, &next, Some(STAGED_ID)));
        assert!(!offered(RUNNING_ID, None, &next, &next, Some(STAGED_ID)));
        assert!(offered(RUNNING_ID, Some("0.0.1-alpha.90+bbbbbbbbbbbb"), &current, &next, Some(STAGED_ID)));
        assert!(!offered(RUNNING_ID, Some("0.0.1-alpha.91+bbbbbbbbbbbb"), &current, &next, Some(STAGED_ID)));
    }

    #[test]
    fn of_two_candidates_of_one_version_only_the_one_cut_later_is_offered() {
        let version = semver::Version::parse("0.0.26").unwrap();
        let (earlier, later) = ("0.0.26+872.ffffffff.ffffffffffff", "0.0.26+880.aaaaaaaa.0123456789ab");
        let offer = |running: &str, data: Option<&str>, notes: &str| offered(running, data, &version, &version, Some(notes));
        assert!(offer(earlier, None, later));
        assert!(!offer(later, None, earlier));
        assert!(!offer(later, None, later));
        assert!(!offer(earlier, Some("0.0.26+890.bbbbbbbb.0123456789ab"), later));
        assert!(offered("0.0.25+31efaa674eee", None, &semver::Version::parse("0.0.25").unwrap(), &version, Some(earlier)));
    }

    enum Artifact {
        Signed,
        Tampered,
        Truncated,
        Stalled,
    }

    struct Channel {
        base: String,
        requests: Arc<AtomicUsize>,
        closed_early: Arc<AtomicUsize>,
    }

    fn base64(text: &str) -> String {
        use base64::Engine;
        base64::engine::general_purpose::STANDARD.encode(text)
    }

    fn signed(bytes: &[u8]) -> (String, String) {
        let pair = minisign::KeyPair::generate_unencrypted_keypair().unwrap();
        let signature = minisign::sign(Some(&pair.pk), &pair.sk, std::io::Cursor::new(bytes), Some("trusted"), Some("untrusted")).unwrap();
        (base64(&pair.pk.to_box().unwrap().to_string()), base64(&signature.into_string()))
    }

    fn answer(stream: &mut std::net::TcpStream, kind: &str, declared: usize, body: &[u8]) {
        let head = format!("HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nContent-Length: {declared}\r\nConnection: close\r\n\r\n");
        if stream.write_all(head.as_bytes()).and_then(|()| stream.write_all(body)).is_err() {
            eprintln!("the fixture's client went away mid-answer");
        }
    }

    fn serve(version: &str, artifact_bytes: Vec<u8>, signature: String, artifact: Artifact) -> Channel {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(AtomicUsize::new(0));
        let closed_early = Arc::new(AtomicUsize::new(0));
        let key = format!("{}-{}", if cfg!(target_os = "macos") { "darwin" } else { "linux" }, std::env::consts::ARCH);
        let manifest = serde_json::json!({
            "version": version,
            "notes": format!("{version}+abcdefabcdef"),
            "pub_date": "2026-09-16T00:00:00Z",
            "platforms": { key: { "url": format!("{base}/artifact"), "signature": signature } },
        }).to_string();
        let counted = requests.clone();
        let early = closed_early.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { break };
                let mut head = [0u8; 2048];
                let read = stream.read(&mut head).unwrap_or(0);
                let request = String::from_utf8_lossy(&head[..read]).to_string();
                counted.fetch_add(1, Ordering::SeqCst);
                if request.starts_with("GET /latest.json") {
                    answer(&mut stream, "application/json", manifest.len(), manifest.as_bytes());
                    continue;
                }
                let body: Vec<u8> = match artifact {
                    Artifact::Signed => artifact_bytes.clone(),
                    Artifact::Tampered => artifact_bytes.iter().map(|byte| byte ^ 0xff).collect(),
                    Artifact::Truncated | Artifact::Stalled => artifact_bytes[..artifact_bytes.len() / 2].to_vec(),
                };
                answer(&mut stream, "application/octet-stream", artifact_bytes.len(), &body);
                if matches!(artifact, Artifact::Stalled) {
                    let mut probe = [0u8; 1];
                    stream.set_read_timeout(Some(Duration::from_secs(60))).unwrap();
                    if !matches!(stream.read(&mut probe), Err(error) if error.kind() == std::io::ErrorKind::WouldBlock || error.kind() == std::io::ErrorKind::TimedOut) {
                        early.fetch_add(1, Ordering::SeqCst);
                    }
                }
            }
        });
        Channel { base, requests, closed_early }
    }

    fn app(channel: &Channel, pubkey: &str, current: &str) -> tauri::App<tauri::test::MockRuntime> {
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().version = Some(current.into());
        context.package_info_mut().version = semver::Version::parse(current).unwrap();
        context.config_mut().plugins.0.insert("updater".into(), serde_json::json!({ "pubkey": pubkey, "endpoints": [format!("{}/latest.json", channel.base)] }));
        tauri::test::mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .unwrap()
    }

    async fn settle(owner: &Updater<PluginBackend<tauri::test::MockRuntime>>, phases: &[Phase]) -> Snapshot {
        tokio::time::timeout(Duration::from_secs(60), async {
            loop {
                let state = owner.read().unwrap();
                if phases.contains(&state.phase) {
                    return state;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap()
    }

    fn owner_of(app: &tauri::App<tauri::test::MockRuntime>, world: &World) -> Arc<Updater<PluginBackend<tauri::test::MockRuntime>>> {
        Updater::new(
            app.package_info().version.to_string(),
            None,
            Arc::new(PluginBackend {
                app: app.handle().clone(),
                running_build_id: app.package_info().version.to_string(),
                stager: Ok(Arc::new(world.stager())),
                choice: Choice::in_folder(&world.layout.data),
                releases: None,
                door: Door { socket: world.layout.data.join("daemon.sock"), credential: world.layout.data.join("app") },
                sleep: never(),
            }),
            None,
            Arc::new(|_| {}),
            Arc::new(|| {}),
            Arc::new(|| None),
        )
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_newer_signed_release_is_checked_downloaded_to_disk_and_staged() {
        let bytes = application_tarball();
        let (pubkey, signature) = signed(&bytes);
        let channel = serve("1.0.1", bytes.clone(), signature, Artifact::Signed);
        let app = app(&channel, &pubkey, "1.0.0");
        let world = World::new();
        *world.staged_id.lock().unwrap() = "1.0.1+abcdefabcdef".into();
        let owner = owner_of(&app, &world);
        owner.discover(Asked::Person).await.unwrap();
        let offer = settle(&owner, &[Phase::Available, Phase::Failed, Phase::Idle]).await;
        let token = offer.token.as_deref().unwrap();
        let folder = world.staged("1.0.1+abcdefabcdef");
        assert!(!folder.join("Tend-1.0.1.app.tar.gz").exists());
        owner.prepare_update(token, crate::updater::Preparation::Download).await.unwrap();
        let saved = settle(&owner, &[Phase::Downloaded, Phase::Failed]).await;
        assert_eq!(saved.phase, Phase::Downloaded);
        assert!(folder.join("Tend-1.0.1.app.tar.gz").is_file());
        assert!(!folder.join("Tend.app").exists());
        owner.prepare_update(token, crate::updater::Preparation::Stage).await.unwrap();
        let staged = settle(&owner, &[Phase::Staged, Phase::Ready, Phase::Failed, Phase::Idle]).await;
        assert_eq!(staged.phase, Phase::Staged, "{staged:?}");
        assert_eq!(staged.version.as_deref(), Some("1.0.1"));
        assert_eq!(staged.notes.as_deref(), Some("1.0.1+abcdefabcdef"));
        assert_eq!(staged.downloaded, Some(bytes.len() as u64));
        assert_eq!(std::fs::read(world.staged("1.0.1+abcdefabcdef").join("Tend-1.0.1.app.tar.gz")).unwrap(), bytes);
        assert!(world.staged("1.0.1+abcdefabcdef").join("Tend.app/Contents/MacOS/tend-daemon").is_file());
        assert_eq!(channel.requests.load(Ordering::SeqCst), 2);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_newer_signed_linux_folder_is_checked_downloaded_staged_and_swapped_in() {
        use sha2::Digest;
        let id = "1.0.1+abcdefabcdef";
        let bytes = linux_tarball(id);
        let (pubkey, signature) = signed(&bytes);
        let channel = serve("1.0.1", bytes.clone(), signature, Artifact::Signed);
        let app = app(&channel, &pubkey, "1.0.0");
        let world = World::linux();
        *world.staged_id.lock().unwrap() = id.into();
        let owner = owner_of(&app, &world);
        owner.check(Asked::Person).await.unwrap();
        let staged = settle(&owner, &[Phase::Staged, Phase::Ready, Phase::Failed, Phase::Idle]).await;
        assert_eq!(staged.phase, Phase::Staged, "{staged:?}");
        let tarball = world.staged(id).join("Tend-1.0.1.tar.gz");
        assert_eq!(std::fs::read(&tarball).unwrap(), bytes);
        let download = Download { tarball, bytes: bytes.len() as u64, sha256: sha2::Sha256::digest(&bytes).into() };
        world.stager().install(&Build { id: id.into(), untested: false }, &download, |_| panic!("Linux never runs the plugin's installer")).unwrap();
        assert_eq!(std::fs::read_to_string(&world.layout.executable).unwrap(), "new window");
        assert_eq!(linux_window_build(&world.layout.application).unwrap(), id);
        assert_eq!(std::fs::read_to_string(world.layout.application.with_extension("previous").join("bin/tend-window")).unwrap(), "running window");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_tampered_linux_folder_is_discarded_before_anything_is_unpacked() {
        let bytes = linux_tarball("1.0.1+abcdefabcdef");
        let (pubkey, signature) = signed(&bytes);
        let channel = serve("1.0.1", bytes, signature, Artifact::Tampered);
        let app = app(&channel, &pubkey, "1.0.0");
        let world = World::linux();
        let owner = owner_of(&app, &world);
        owner.check(Asked::Person).await.unwrap();
        let failed = settle(&owner, &[Phase::Staged, Phase::Ready, Phase::Failed]).await;
        assert!(failed.message.as_deref().unwrap().contains("signature"), "{failed:?}");
        assert!(!world.layout.data.join("installs").exists());
        assert_eq!(std::fs::read_to_string(&world.layout.executable).unwrap(), "running window");
    }

    #[test]
    fn only_a_single_github_release_feed_has_a_public_release_list() {
        let list = |endpoints| github_releases(&config(serde_json::json!({ "endpoints": endpoints })));
        let feed = "https://github.com/example/tend/releases/latest/download/latest.json";
        assert_eq!(list(vec![feed]), Some(Releases { list: "https://api.github.com/repos/example/tend/releases?per_page=30".into(), downloads: "https://github.com/example/tend/releases/download".into(), pages: "https://github.com/example/tend/releases/tag".into(), search: CANDIDATE_SEARCH }));
        assert_eq!(list(vec![feed, feed]), None);
        assert_eq!(list(vec!["http://127.0.0.1:5197/latest.json"]), None);
        assert_eq!(list(vec!["https://example.com/owner/repo/releases/latest/download/latest.json"]), None);
        assert_eq!(list(vec!["https://github.com/example/tend/releases/latest/download/other.json"]), None);
    }

    const HERE: &str = "0.0.26+872.ab12cd34.0123456789ab";
    const LATER: &str = "0.0.26+880.bbbbbbbb.0123456789ab";

    /// A GitHub that answers each path with one body, or 503 for a path it is not given.
    fn github(pages: Vec<(&'static str, String)>) -> Channel {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(AtomicUsize::new(0));
        let counted = requests.clone();
        std::thread::spawn(move || {
            let mut held = Vec::new();
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { break };
                let mut head = [0u8; 2048];
                let read = stream.read(&mut head).unwrap_or(0);
                let request = String::from_utf8_lossy(&head[..read]).to_string();
                counted.fetch_add(1, Ordering::SeqCst);
                let path = request.split(' ').nth(1).unwrap_or_default().to_owned();
                match pages.iter().find(|(one, _)| *one == path) {
                    Some((_, body)) if body == STALLS => held.push(stream),
                    Some((_, body)) => answer(&mut stream, "application/json", body.len(), body.as_bytes()),
                    None => stream.write_all(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap(),
                }
            }
        });
        Channel { base, requests, closed_early: Arc::new(AtomicUsize::new(0)) }
    }

    const STALLS: &str = "this page never answers";

    fn never() -> Sleep {
        Arc::new(|_| Box::pin(std::future::pending()))
    }

    fn at_once() -> Sleep {
        Arc::new(|_| Box::pin(std::future::ready(())))
    }

    fn feed_of(build: &str) -> String {
        let key = format!("{}-{}", if cfg!(target_os = "macos") { "darwin" } else { "linux" }, std::env::consts::ARCH);
        serde_json::json!({
            "version": build.split('+').next().unwrap(),
            "notes": build,
            "pub_date": "2026-12-24T00:00:00Z",
            "platforms": { key: { "url": "https://example.test/app", "signature": "unread" } },
        }).to_string()
    }

    fn list_of(entries: &[(&str, &str)]) -> String {
        serde_json::Value::from(entries.iter().map(|(tag, at)| serde_json::json!({ "tag_name": tag, "draft": false, "created_at": at, "assets": [] })).collect::<Vec<_>>()).to_string()
    }

    struct Reader {
        world: World,
        owner: Arc<Updater<PluginBackend<tauri::test::MockRuntime>>>,
        emitted: Arc<Mutex<Vec<Snapshot>>>,
        _app: tauri::App<tauri::test::MockRuntime>,
    }

    impl Reader {
        fn on(channel: &Channel, running: &str) -> Self {
            Self::sleeping(channel, running, never())
        }

        fn sleeping(channel: &Channel, running: &str, sleep: Sleep) -> Self {
            let world = World::new();
            let app = app(channel, "RWT", running.split('+').next().unwrap());
            let backend = PluginBackend {
                app: app.handle().clone(),
                running_build_id: running.into(),
                stager: Ok(Arc::new(world.stager())),
                choice: Choice::in_folder(&world.layout.data),
                releases: Some(Releases { list: format!("{}/list", channel.base), downloads: format!("{}/download", channel.base), pages: "https://github.com/example/tend/releases/tag".into(), search: CANDIDATE_SEARCH }),
                door: Door { socket: world.layout.data.join("daemon.sock"), credential: world.layout.data.join("app") },
                sleep,
            };
            let emitted = Arc::new(Mutex::new(Vec::new()));
            let heard = emitted.clone();
            let owner = Updater::new(running.split('+').next().unwrap().into(), None, Arc::new(backend), None, Arc::new(move |snapshot| heard.lock().unwrap().push(snapshot)), Arc::new(|| {}), Arc::new(|| None));
            Self { world, owner, emitted, _app: app }
        }

        async fn offered(&self, from: usize) -> Snapshot {
            tokio::time::timeout(Duration::from_secs(60), async {
                loop {
                    let seen = self.emitted.lock().unwrap()[from..].to_vec();
                    let checked = seen.iter().skip_while(|one| one.phase != Phase::Checking);
                    if let Some(found) = checked.into_iter().find(|one| matches!(one.phase, Phase::Downloading | Phase::Idle | Phase::Failed)) {
                        return found.clone();
                    }
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            })
            .await
            .unwrap()
        }

        async fn asked(&self) -> Snapshot {
            self.owner.discover(Asked::Person).await.unwrap();
            settle(&self.owner, &[Phase::Available, Phase::Failed, Phase::Idle]).await
        }

        async fn chose(&self, offers: Offers) -> Snapshot {
            let from = self.emitted.lock().unwrap().len();
            self.owner.choose(offers).await.unwrap();
            self.offered(from).await
        }
    }

    fn both(released: &str, candidate: &str) -> Vec<(&'static str, String)> {
        vec![
            ("/latest.json", feed_of(released)),
            ("/list", list_of(&[("v0.0.25", "2026-12-23T00:00:00Z"), ("candidate-bbbbbbbb", "2026-12-24T12:00:00Z"), ("candidate-ab12cd34", "2026-12-24T09:00:00Z"), ("candidates", "2026-12-25T00:00:00Z")])),
            ("/download/candidate-bbbbbbbb/latest.json", feed_of(candidate)),
        ]
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn only_released_versions_are_offered_until_candidates_are_chosen() {
        let channel = github(both("0.0.25+31efaa674eee", LATER));
        let here = Reader::on(&channel, "0.0.25+31efaa674eee");
        let released = here.asked().await;
        assert_eq!((released.phase, released.version, released.offers), (Phase::Idle, None, Offers::Released));
        assert_eq!(channel.requests.load(Ordering::SeqCst), 1, "the list of candidates is not even asked for");
        std::fs::write(here.world.layout.data.join("update-choice"), "broken").unwrap();
        assert_eq!(here.asked().await.phase, Phase::Idle);

        let offer = here.chose(Offers::Candidates).await;
        assert_eq!((offer.phase, offer.offered, offer.notes.as_deref()), (Phase::Downloading, Some(Standing::Candidate), Some(LATER)));
        assert_eq!(offer.page.as_deref(), Some("https://github.com/example/tend/releases/tag/candidate-bbbbbbbb"));

        let back = here.chose(Offers::Released).await;
        assert_eq!((back.phase, back.version, back.token), (Phase::Idle, None, None));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn on_candidates_the_newer_of_both_is_offered_and_never_an_older_one() {
        let next = "0.0.27+901.cccccccc.0123456789ab";
        for (running, released, candidate, expected) in [
            (HERE, "0.0.25+31efaa674eee", LATER, Some((LATER, Standing::Candidate))),
            (HERE, next, LATER, Some((next, Standing::Released))),
            (HERE, LATER, LATER, Some((LATER, Standing::Released))),
            (LATER, "0.0.25+31efaa674eee", HERE, None),
            (LATER, HERE, LATER, None),
        ] {
            let here = Reader::on(&github(both(released, candidate)), running);
            let offer = here.chose(Offers::Candidates).await;
            assert_eq!(offer.notes.as_deref().zip(offer.offered), expected, "{running}: {released} and {candidate}");
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn dropping_a_candidate_removes_its_files() {
        let here = Reader::on(&github(both(HERE, HERE)), HERE);
        let kept = here.world.staged(LATER);
        std::fs::create_dir_all(&kept).unwrap();
        std::fs::write(kept.join("Tend-0.0.26.app.tar.gz"), "a candidate").unwrap();
        here.chose(Offers::Released).await;
        assert!(!kept.exists());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_newest_candidate_is_the_one_furthest_along_main_whatever_its_date() {
        let mut pages = both("0.0.25+31efaa674eee", LATER);
        pages[1].1 = serde_json::json!([
            { "tag_name": "candidate-ab12cd34", "name": "Candidate ab12cd34, commit 872 on main", "draft": false, "created_at": "2026-12-25T00:00:00Z" },
            { "tag_name": "candidate-bbbbbbbb", "name": "Candidate bbbbbbbb, commit 880 on main", "draft": false, "created_at": "2026-12-24T00:00:00Z" },
        ]).to_string();
        let offer = Reader::on(&github(pages), HERE).chose(Offers::Candidates).await;
        assert_eq!(offer.notes.as_deref(), Some(LATER));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_odd_title_does_not_hold_later_candidates_back() {
        let mut pages = both("0.0.25+31efaa674eee", LATER);
        pages[1].1 = serde_json::json!([
            { "tag_name": "candidate-ab12cd34", "name": "Candidate ab12cd34, commit 9999 on main", "draft": false, "created_at": "2026-12-24T00:00:00Z" },
            { "tag_name": "candidate-bbbbbbbb", "name": "Candidate bbbbbbbb, commit 880 on main", "draft": false, "created_at": "2026-12-24T00:00:00Z" },
        ]).to_string();
        pages.push(("/download/candidate-ab12cd34/latest.json", feed_of("0.0.26+860.dddddddd.0123456789ab")));
        let offer = Reader::on(&github(pages), HERE).chose(Offers::Candidates).await;
        assert_eq!(offer.notes.as_deref(), Some(LATER));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn broken_newest_candidates_do_not_strand_an_older_good_one() {
        let titled = |count: u64| serde_json::json!({ "tag_name": format!("candidate-{count:08}"), "name": format!("Candidate {count:08}, commit {count} on main"), "draft": false, "created_at": "2026-12-24T00:00:00Z" });
        let list = serde_json::Value::from((860..=890).rev().step_by(5).map(titled).collect::<Vec<_>>()).to_string();
        let channel = github(vec![("/latest.json", feed_of("0.0.25+31efaa674eee")), ("/list", list), ("/download/candidate-00000875/latest.json", feed_of("0.0.26+875.cccccccc.0123456789ab"))]);
        let offer = Reader::on(&channel, "0.0.26+870.ab12cd34.0123456789ab").chose(Offers::Candidates).await;
        assert_eq!((offer.phase, offer.notes.as_deref()), (Phase::Downloading, Some("0.0.26+875.cccccccc.0123456789ab")));
        assert_eq!(channel.requests.load(Ordering::SeqCst), 2 + 4, "the released feed, the list, and the four candidates from 890 down to 875");

        let newest = github(vec![("/latest.json", feed_of("0.0.25+31efaa674eee")), ("/list", serde_json::Value::from((860..=890).rev().step_by(5).map(titled).collect::<Vec<_>>()).to_string())]);
        let offer = Reader::on(&newest, "0.0.26+890.ab12cd34.0123456789ab").chose(Offers::Candidates).await;
        assert_eq!((offer.phase, offer.version), (Phase::Idle, None));
        assert_eq!(newest.requests.load(Ordering::SeqCst), 2, "no candidate at or behind the running build is asked for");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_limit_holds_the_whole_candidate_search_and_a_released_offer_still_stands() {
        let titled = |count: u64| serde_json::json!({ "tag_name": format!("candidate-{count:08}"), "name": format!("Candidate {count:08}, commit {count} on main"), "draft": false, "created_at": "2026-12-24T00:00:00Z" });
        let list = serde_json::Value::from([890, 885].map(titled).to_vec()).to_string();
        let pages = |released: &str| vec![("/latest.json", feed_of(released)), ("/list", list.clone()), ("/download/candidate-00000890/latest.json", STALLS.to_owned()), ("/download/candidate-00000885/latest.json", STALLS.to_owned())];
        let stalled = Reader::sleeping(&github(pages("0.0.25+31efaa674eee")), HERE, at_once()).chose(Offers::Candidates).await;
        assert_eq!(stalled.phase, Phase::Failed);
        assert!(stalled.message.as_deref().is_some_and(|said| said.contains("could not all be read in time")), "{:?}", stalled.message);
        let offered = Reader::sleeping(&github(pages("0.0.27+901.cccccccc.0123456789ab")), HERE, at_once()).chose(Offers::Candidates).await;
        assert_eq!((offered.phase, offered.offered), (Phase::Downloading, Some(Standing::Released)));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_candidate_learns_that_it_was_released_and_is_offered_nothing() {
        let here = Reader::on(&github(both(HERE, HERE)), HERE);
        let state = here.chose(Offers::Candidates).await;
        assert_eq!((state.phase, state.running, state.version), (Phase::Idle, Standing::Released, None));
        let candidate = Reader::on(&github(both("0.0.25+31efaa674eee", HERE)), HERE).chose(Offers::Candidates).await;
        assert_eq!((candidate.phase, candidate.running), (Phase::Idle, Standing::Candidate));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn when_github_answers_only_in_part_the_part_it_answers_still_counts() {
        let released = "0.0.27+901.cccccccc.0123456789ab";
        let only_released = Reader::on(&github(vec![("/latest.json", feed_of(released))]), HERE).chose(Offers::Candidates).await;
        assert_eq!((only_released.phase, only_released.offered), (Phase::Downloading, Some(Standing::Released)));
        let mut pages = both(released, LATER);
        pages.remove(0);
        let only_candidate = Reader::on(&github(pages), HERE).chose(Offers::Candidates).await;
        assert_eq!((only_candidate.phase, only_candidate.offered), (Phase::Downloading, Some(Standing::Candidate)));
        let current = Reader::on(&github(vec![("/latest.json", feed_of(HERE))]), HERE).chose(Offers::Candidates).await;
        assert_eq!(current.phase, Phase::Failed, "nothing newer is only said when both were read");
        let down = Reader::on(&github(vec![]), HERE).chose(Offers::Candidates).await;
        assert_eq!((down.phase, down.version, down.offers), (Phase::Failed, None, Offers::Candidates));
        for list in ["{}".to_owned(), "[]".to_owned(), list_of(&[("candidate-zzzzzzzz", "2026-12-24T12:00:00Z")])] {
            let offer = Reader::on(&github(vec![("/latest.json", feed_of(HERE)), ("/list", list)]), HERE).chose(Offers::Candidates).await;
            assert_eq!(offer.version, None);
        }
    }

    fn response(status: &str, body: &str) -> Channel {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let reply = format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{body}");
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            use std::io::BufRead;
            let mut request = std::io::BufReader::new(&stream);
            let mut line = String::new();
            while request.read_line(&mut line).unwrap() > 0 && line != "\r\n" {
                line.clear();
            }
            stream.write_all(reply.as_bytes()).unwrap();
        });
        Channel { base, requests: Arc::new(AtomicUsize::new(0)), closed_early: Arc::new(AtomicUsize::new(0)) }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_empty_channel_finishes_the_check_but_http_errors_still_allow_retry() {
        let (key, _) = signed(b"unused");
        for (status, expected) in [("204 No Content", Phase::Idle), ("503 Unavailable", Phase::Failed), ("404 Not Found", Phase::Failed)] {
            let channel = response(status, "");
            let app = app(&channel, &key, "1.0.0");
            let world = World::new();
            let owner = owner_of(&app, &world);
            owner.discover(Asked::Person).await.unwrap();
            let result = settle(&owner, &[Phase::Idle, Phase::Failed, Phase::Available]).await;
            assert_eq!((result.phase, result.version, result.token), (expected, None, None));
            if expected == Phase::Idle {
                assert_eq!(result.message.as_deref(), Some("No newer version is available."));
            }
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_equal_or_older_release_leaves_the_build_current() {
        let (pubkey, signature) = signed(b"unused");
        for version in ["1.0.0", "0.9.9", "1.0.0-alpha.9"] {
            let channel = serve(version, b"unused".to_vec(), signature.clone(), Artifact::Signed);
            let app = app(&channel, &pubkey, "1.0.0");
            let world = World::new();
            let owner = owner_of(&app, &world);
            owner.check(Asked::Person).await.unwrap();
            let idle = settle(&owner, &[Phase::Idle, Phase::Failed]).await;
            assert_eq!(idle.phase, Phase::Idle, "{version}: {idle:?}");
            assert!(idle.message.unwrap().contains("No newer version"));
            assert_eq!(channel.requests.load(Ordering::SeqCst), 1);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_tampered_or_truncated_download_is_discarded_and_the_app_stays_usable() {
        let bytes: Vec<u8> = (0..100_000u32).map(|n| (n * 7) as u8).collect();
        let (pubkey, signature) = signed(&bytes);
        for (artifact, expected) in [(Artifact::Tampered, "signature"), (Artifact::Truncated, "reached")] {
            let channel = serve("2.0.0", bytes.clone(), signature.clone(), artifact);
            let app = app(&channel, &pubkey, "1.0.0");
            let world = World::new();
            let owner = owner_of(&app, &world);
            owner.check(Asked::Person).await.unwrap();
            let failed = settle(&owner, &[Phase::Staged, Phase::Ready, Phase::Failed]).await;
            assert_eq!(failed.phase, Phase::Failed, "{failed:?}");
            assert!(failed.message.as_deref().unwrap().contains(expected), "{failed:?}");
            assert!(failed.token.is_none());
            assert!(!world.layout.data.join("installs/staged").exists());
            owner.check(Asked::Person).await.unwrap();
            assert_eq!(settle(&owner, &[Phase::Failed]).await.phase, Phase::Failed);
            assert_eq!(channel.requests.load(Ordering::SeqCst), 4);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn canceling_a_stalled_download_closes_the_connection_and_returns_to_idle() {
        let bytes: Vec<u8> = vec![7; 4 * 1024 * 1024];
        let (pubkey, signature) = signed(&bytes);
        let channel = serve("2.0.0", bytes, signature, Artifact::Stalled);
        let app = app(&channel, &pubkey, "1.0.0");
        let world = World::new();
        let owner = owner_of(&app, &world);
        owner.check(Asked::Person).await.unwrap();
        let downloading = settle(&owner, &[Phase::Downloading]).await;
        assert!(downloading.downloaded.is_some());
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(channel.closed_early.load(Ordering::SeqCst), 0, "the stalled download holds its socket until cancel");
        let idle = owner.cancel().await.unwrap();
        assert_eq!(idle.phase, Phase::Idle);
        tokio::time::timeout(Duration::from_secs(10), async {
            while channel.closed_early.load(Ordering::SeqCst) == 0 {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("the server saw the download's socket close");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_wrong_release_key_fails_every_download_before_install() {
        let bytes = b"artifact".to_vec();
        let (_, signature) = signed(&bytes);
        let (other_key, _) = signed(b"other");
        let channel = serve("2.0.0", bytes, signature, Artifact::Signed);
        let app = app(&channel, &other_key, "1.0.0");
        let world = World::new();
        let owner = owner_of(&app, &world);
        owner.check(Asked::Person).await.unwrap();
        let failed = settle(&owner, &[Phase::Staged, Phase::Ready, Phase::Failed]).await;
        assert_eq!(failed.phase, Phase::Failed);
        assert!(owner.install("update-1").await.is_err());
    }

    fn config(updater: serde_json::Value) -> tauri::Config {
        let mut config = tauri::test::mock_context::<tauri::Wry, _>(tauri::test::noop_assets()).config().clone();
        config.plugins.0.insert("updater".into(), updater);
        config
    }

    #[test]
    fn a_build_without_a_key_or_a_channel_is_unavailable_not_current() {
        let installed = Path::new("/Applications/Tend.app/Contents/MacOS/tend-window");
        let unconfigured = tauri::test::mock_context::<tauri::Wry, _>(tauri::test::noop_assets()).config().clone();
        assert!(unavailable_reason(&unconfigured, installed).unwrap().contains("no update channel"));
        assert!(unavailable_reason(&config(serde_json::json!({ "pubkey": "", "endpoints": ["https://example.test/latest.json"] })), installed).is_some());
        assert!(unavailable_reason(&config(serde_json::json!({ "pubkey": "RWT", "endpoints": [] })), installed).is_some());
        assert!(unavailable_reason(&config(serde_json::json!({ "pubkey": "RWT", "endpoints": ["https://example.test/latest.json"] })), installed).is_none());
    }

    #[test]
    fn the_committed_updater_block_names_the_loopback_channel_and_starts_the_shell_ready_to_check() {
        let committed: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let block = committed["plugins"]["updater"].clone();
        assert_eq!(block["endpoints"], serde_json::json!(["http://127.0.0.1:5197/latest.json"]));
        assert_eq!(block["dangerousInsecureTransportProtocol"], true);
        assert!(block["pubkey"].as_str().is_some_and(|key| !key.is_empty()));
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().plugins.0.insert("updater".into(), block);
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .expect("the shell starts with the committed updater block");
        let world = World::new();
        let door = Door { socket: world.layout.data.join("daemon.sock"), credential: world.layout.data.join("app") };
        install_updates_on(app.handle(), Ok(world.stager()), Ok(RUNNING_ID.into()), Choice::in_folder(&world.layout.data), door, Arc::new(|| None));
        let owner = app.state::<UpdatesState<tauri::test::MockRuntime>>().owner.clone();
        assert_eq!(owner.read().unwrap().phase, Phase::Idle);
    }

    #[test]
    fn a_window_whose_own_build_cannot_be_read_is_unavailable_and_says_why() {
        let world = World::new();
        assert_eq!(window_build(&world.layout.application).unwrap_err(), format!("{} names no build of Tend.", world.layout.application.join("Contents/Info.plist").display()));
        std::fs::write(world.layout.application.join("Contents/Info.plist"), "<dict>\n\t<key>TendBuild</key>\n\t<string>0.1.1+abcdef012345</string>\n</dict>").unwrap();
        assert_eq!(window_build(&world.layout.application).unwrap(), "0.1.1+abcdef012345");
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().plugins.0.insert("updater".into(), serde_json::json!({ "pubkey": "RWT", "endpoints": ["http://127.0.0.1:5197/latest.json"] }));
        let app = tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).unwrap();
        let door = Door { socket: world.layout.data.join("daemon.sock"), credential: world.layout.data.join("app") };
        install_updates_on(app.handle(), Ok(world.stager()), Err("The window names no build.".into()), Choice::in_folder(&world.layout.data), door, Arc::new(|| None));
        let state = app.state::<UpdatesState<tauri::test::MockRuntime>>().owner.read().unwrap();
        assert_eq!((state.phase, state.message.as_deref()), (Phase::Unavailable, Some("The window names no build.")));
    }

    #[test]
    fn the_linux_app_reads_its_build_from_its_share_tend_folder() {
        let root = tempfile::tempdir().unwrap();
        let app = root.path().join("app");
        let file = app.join("share").join("tend").join(crate::update_stager::BUILD_FILE);
        std::fs::create_dir_all(app.join("bin")).unwrap();
        assert!(linux_window_build(&app).unwrap_err().starts_with(&format!("{} could not be read: ", file.display())));
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, r#"{"name":"Tend","identifier":"dev.tend.window","version":"0.1.1","build":"not a build"}"#).unwrap();
        assert_eq!(linux_window_build(&app).unwrap_err(), format!("{} names no build of Tend.", file.display()));
        std::fs::write(&file, r#"{"name":"Tend","build":"0.1.1+abcdef012345"}"#).unwrap();
        assert_eq!(linux_window_build(&app).unwrap_err(), format!("{} names no build of Tend.", file.display()));
        std::fs::write(&file, r#"{"name":"Tend","identifier":"dev.tend.window","version":"0.1.1","build":"0.1.1+abcdef012345"}"#).unwrap();
        assert_eq!(linux_window_build(&app).unwrap(), "0.1.1+abcdef012345");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_mac_window_updates_itself() {
        assert!(crate::platform::self_updating(World::new().layout.clone()).is_ok());
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn a_linux_window_in_its_own_folder_updates_itself_and_one_outside_an_app_folder_does_not() {
        let world = World::linux();
        assert!(crate::platform::self_updating(world.layout.clone()).is_ok());
        assert!(crate::platform::self_updating(World::new().layout.clone()).unwrap_err().contains("is not the window of a Tend app folder"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_translocated_app_is_told_to_move_to_applications() {
        let translocated = Path::new("/private/var/folders/xx/T/AppTranslocation/1234/d/Tend.app/Contents/MacOS/tend-window");
        let ready = config(serde_json::json!({ "pubkey": "RWT", "endpoints": ["https://example.test/latest.json"] }));
        assert!(unavailable_reason(&ready, translocated).unwrap().contains("Applications"));
    }

}
