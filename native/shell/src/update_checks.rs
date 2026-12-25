use crate::http_head::header_end;
use crate::updater::{Asked, Backend, NextCheck, Snapshot, Updater, Work};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::mpsc;

pub const UPDATE_CHECK_SOCKET: &str = "update-check.sock";
const UPDATE_CHECK_REQUEST: &[u8] = b"POST /native/update-check HTTP/1.";
const CHECK_EVERY: Duration = Duration::from_secs(10 * 60);
pub const TICK: Duration = Duration::from_secs(5);
pub const SLEEP_GAP: Duration = Duration::from_secs(30);

pub type Sleep = Arc<dyn Fn(Duration) -> Pin<Box<dyn Future<Output = ()> + Send>> + Send + Sync>;

pub fn real_sleep() -> Sleep {
    Arc::new(|duration| Box::pin(tokio::time::sleep(duration)))
}
pub type Clock = Arc<dyn Fn() -> (Instant, SystemTime) + Send + Sync>;
pub type Planned = Arc<Mutex<Option<SystemTime>>>;

#[derive(Debug)]
pub struct WakeDetector {
    last: Instant,
    last_wall: SystemTime,
    tick: Duration,
    gap: Duration,
}

impl WakeDetector {
    pub fn new(now: Instant, wall: SystemTime, tick: Duration, gap: Duration) -> Self {
        Self { last: now, last_wall: wall, tick, gap }
    }

    pub fn observe(&mut self, now: Instant, wall: SystemTime) -> Option<Duration> {
        let elapsed = now.saturating_duration_since(self.last);
        let wall_elapsed = wall.duration_since(self.last_wall).unwrap_or(Duration::ZERO);
        self.last = now;
        self.last_wall = wall;
        let unseen = wall_elapsed.saturating_sub(elapsed);
        if unseen > self.gap {
            return Some(unseen);
        }
        (elapsed > self.tick + self.gap).then_some(elapsed)
    }
}


#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CheckReason {
    Interval,
    Wake,
    Poke,
}

fn offer_check(reasons: &mpsc::Sender<CheckReason>, reason: CheckReason) -> bool {
    !matches!(reasons.try_send(reason), Err(mpsc::error::TrySendError::Closed(_)))
}

pub async fn every(interval: Duration, sleep: Sleep, clock: Clock, planned: Planned, reasons: mpsc::Sender<CheckReason>) {
    while offer_check(&reasons, CheckReason::Interval) {
        if let Ok(mut planned) = planned.lock() {
            *planned = Some(clock().1 + interval);
        }
        sleep(interval).await;
    }
}

pub fn clock_time(at: SystemTime) -> Option<String> {
    let seconds = libc::time_t::try_from(at.duration_since(SystemTime::UNIX_EPOCH).ok()?.as_secs()).ok()?;
    let mut local: libc::tm = unsafe { std::mem::zeroed() };
    if unsafe { libc::localtime_r(&seconds, &mut local) }.is_null() {
        return None;
    }
    Some(format!("{:02}:{:02}", local.tm_hour, local.tm_min))
}

pub fn next_planned(planned: Planned) -> NextCheck {
    Arc::new(move |checks| planned.lock().ok().and_then(|at| *at).map(|at| at + CHECK_EVERY * checks.saturating_sub(1)).and_then(clock_time))
}

pub async fn on_wake(sleep: Sleep, clock: Clock, reasons: mpsc::Sender<CheckReason>) {
    let (now, wall) = clock();
    let mut wake = WakeDetector::new(now, wall, TICK, SLEEP_GAP);
    loop {
        sleep(TICK).await;
        let (now, wall) = clock();
        if wake.observe(now, wall).is_some() && !offer_check(&reasons, CheckReason::Wake) {
            return;
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Request {
    Check,
    State,
    Install(String),
    SwitchNow,
}

fn request_of(head: &[u8]) -> Option<Request> {
    if head.starts_with(UPDATE_CHECK_REQUEST) {
        return Some(Request::Check);
    }
    let line = std::str::from_utf8(head).ok()?.split("\r\n").next()?;
    let mut words = line.split(' ');
    let (method, path, version) = (words.next()?, words.next()?, words.next()?);
    if !version.starts_with("HTTP/1.") || words.next().is_some() {
        return None;
    }
    match (method, path) {
        ("GET", "/native/update-state") => Some(Request::State),
        ("POST", "/native/update-switch") => Some(Request::SwitchNow),
        ("POST", path) => path
            .strip_prefix("/native/update-install/")
            .filter(|token| !token.is_empty() && token.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-'))
            .map(|token| Request::Install(token.to_owned())),
        _ => None,
    }
}

fn empty(status: &str) -> Vec<u8> {
    format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").into_bytes()
}

fn answered(kind: &str, status: &str, body: &[u8]) -> Vec<u8> {
    let mut answer = format!("HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).into_bytes();
    answer.extend_from_slice(body);
    answer
}

fn snapshot_answer(result: Result<Snapshot, String>) -> Vec<u8> {
    match result.and_then(|snapshot| serde_json::to_vec(&snapshot).map_err(|error| error.to_string())) {
        Ok(body) => answered("application/json", "200 OK", &body),
        Err(message) => answered("text/plain; charset=utf-8", "409 Conflict", message.as_bytes()),
    }
}

async fn answer_request<B: Backend>(mut stream: tokio::net::UnixStream, reasons: mpsc::Sender<CheckReason>, owner: Arc<Updater<B>>) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut head = Vec::new();
    let mut chunk = [0u8; 512];
    let read = tokio::time::timeout(Duration::from_secs(2), async {
        while header_end(&head).is_none() && head.len() < 8 * 1024 {
            let count = stream.read(&mut chunk).await?;
            if count == 0 {
                break;
            }
            head.extend_from_slice(&chunk[..count]);
        }
        Ok::<(), std::io::Error>(())
    })
    .await;
    let request = (read.is_ok_and(|read| read.is_ok()) && header_end(&head).is_some()).then(|| request_of(&head)).flatten();
    let answer = match request {
        Some(Request::Check) if offer_check(&reasons, CheckReason::Poke) => empty("202 Accepted"),
        Some(Request::Check) => empty("503 Service Unavailable"),
        Some(Request::State) => snapshot_answer(owner.read()),
        Some(Request::Install(token)) => snapshot_answer(owner.install(&token).await),
        Some(Request::SwitchNow) => snapshot_answer(owner.switch_now().await),
        None => empty("404 Not Found"),
    };
    stream.write_all(&answer).await.ok();
}

pub async fn serve_requests<B: Backend>(listener: tokio::net::UnixListener, reasons: mpsc::Sender<CheckReason>, owner: Arc<Updater<B>>) {
    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                tokio::spawn(answer_request(stream, reasons.clone(), owner.clone()));
            }
            Err(error) => {
                eprintln!("[tend] the update-check socket stopped accepting: {error}");
                return;
            }
        }
    }
}

pub async fn drive_checks<F: Future<Output = Result<Snapshot, String>>>(check: impl Fn(CheckReason) -> F, mut reasons: mpsc::Receiver<CheckReason>) {
    while let Some(reason) = reasons.recv().await {
        if let Err(message) = check(reason).await {
            eprintln!("[tend] the update check ({reason:?}) did not start: {message}");
        }
    }
}

fn bind_pokes(path: &Path) -> std::io::Result<tokio::net::UnixListener> {
    match std::fs::remove_file(path) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    let listener = tokio::net::UnixListener::bind(path)?;
    std::fs::set_permissions(path, std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
    Ok(listener)
}

// A first open runs before the daemon has made its data folder.
async fn bind_pokes_once_there(path: &Path, sleep: Sleep) -> std::io::Result<tokio::net::UnixListener> {
    loop {
        match bind_pokes(path) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => sleep(TICK).await,
            bound => return bound,
        }
    }
}

pub fn start_checks<B: Backend>(owner: Arc<Updater<B>>, poke_socket: PathBuf, planned: Planned) {
    let (reasons, received) = mpsc::channel(1);
    let sleep = real_sleep();
    let clock: Clock = Arc::new(|| (Instant::now(), SystemTime::now()));
    tauri::async_runtime::spawn(every(CHECK_EVERY, sleep.clone(), clock.clone(), planned, reasons.clone()));
    tauri::async_runtime::spawn(on_wake(sleep.clone(), clock, reasons.clone()));
    let served = owner.clone();
    tauri::async_runtime::spawn(async move {
        match bind_pokes_once_there(&poke_socket, sleep).await {
            Ok(listener) => serve_requests(listener, reasons, served).await,
            Err(error) => eprintln!("[tend] {} could not be opened: {error}", poke_socket.display()),
        }
    });
    tauri::async_runtime::spawn(drive_checks(scheduled(owner), received));
}

fn scheduled<B: Backend>(owner: Arc<Updater<B>>) -> impl Fn(CheckReason) -> Work<Snapshot> {
    move |_| {
        let owner = owner.clone();
        Box::pin(async move { owner.check(Asked::Schedule).await })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::*;
    use crate::updater::{Hold, Phase};
    use crate::updater::tests::{staged, until, world};
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn a_tick_the_wall_clock_outran_is_a_wake_and_an_ordinary_or_busy_one_is_not() {
        let start = Instant::now();
        let wall = SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000);
        let mut wake = WakeDetector::new(start, wall, Duration::from_secs(5), Duration::from_secs(30));
        let at = |mono: u64, real: u64| (start + Duration::from_secs(mono), wall + Duration::from_secs(real));
        let (mono, real) = at(5, 5);
        assert_eq!(wake.observe(mono, real), None);
        let (mono, real) = at(12, 12);
        assert_eq!(wake.observe(mono, real), None, "a busy tick is not a nap");
        let (mono, real) = at(17, 17 + 3_600);
        assert_eq!(wake.observe(mono, real), Some(Duration::from_secs(3_600)));
        let (mono, real) = at(22, 22 + 3_600);
        assert_eq!(wake.observe(mono, real), None, "the wake is reported once");
        let (mono, real) = at(27, 22 + 3_600);
        assert_eq!(wake.observe(mono, real), None);
        let (mono, real) = at(32, 27 + 3_600);
        assert_eq!(wake.observe(mono, real), None);
    }

    #[test]
    fn a_tick_that_took_far_too_long_on_a_clock_that_runs_through_sleep_is_a_wake() {
        let start = Instant::now();
        let wall = SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000);
        let mut wake = WakeDetector::new(start, wall, Duration::from_secs(5), Duration::from_secs(30));
        let slept = wake.observe(start + Duration::from_secs(3_605), wall + Duration::from_secs(3_605));
        assert_eq!(slept, Some(Duration::from_secs(3_605)));
        assert_eq!(wake.observe(start + Duration::from_secs(3_610), wall + Duration::from_secs(3_610)), None);
    }

    fn controlled_sleep() -> (Sleep, mpsc::UnboundedReceiver<Duration>, Arc<tokio::sync::Notify>) {
        let (asked, asks) = mpsc::unbounded_channel();
        let wake = Arc::new(tokio::sync::Notify::new());
        let woken = wake.clone();
        let sleep: Sleep = Arc::new(move |duration| {
            asked.send(duration).ok();
            let woken = woken.clone();
            Box::pin(async move { woken.notified().await })
        });
        (sleep, asks, wake)
    }

    #[tokio::test]
    async fn the_timed_check_fires_at_once_and_on_each_injected_interval() {
        let (sleep, mut asks, wake) = controlled_sleep();
        let (reasons, mut received) = mpsc::channel(1);
        let wall = SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000);
        let planned = Planned::default();
        let timer = tokio::spawn(every(CHECK_EVERY, sleep, Arc::new(move || (Instant::now(), wall)), planned.clone(), reasons));
        assert_eq!(received.recv().await, Some(CheckReason::Interval));
        assert_eq!(asks.recv().await, Some(Duration::from_secs(600)));
        assert_eq!(*planned.lock().unwrap(), Some(wall + CHECK_EVERY));
        assert!(received.try_recv().is_err());
        wake.notify_one();
        assert_eq!(received.recv().await, Some(CheckReason::Interval));
        timer.abort();
    }

    #[test]
    fn the_next_planned_check_reads_as_a_local_clock_time_and_none_before_one_is_planned() {
        let planned = Planned::default();
        let next = next_planned(planned.clone());
        assert_eq!(next(1), None);
        *planned.lock().unwrap() = Some(SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000));
        let shown = next(1).unwrap();
        let later = next(4).unwrap();
        let minutes = |at: &str| at[..2].parse::<u32>().unwrap() * 60 + at[3..].parse::<u32>().unwrap();
        assert_eq!((minutes(&later) + 24 * 60 - minutes(&shown)) % (24 * 60), 30, "three checks after the next one");
        assert_eq!((shown.len(), shown.as_bytes()[2]), (5, b':'));
        assert!(shown.ends_with(":00") || shown.ends_with(":30") || shown.ends_with(":45"), "{shown}");
    }

    #[tokio::test]
    async fn a_wake_the_wall_clock_shows_fires_a_check_and_an_ordinary_tick_does_not() {
        let (sleep, mut asks, wake) = controlled_sleep();
        let start = (Instant::now(), SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000));
        let now = Arc::new(Mutex::new(start));
        let read = now.clone();
        let clock: Clock = Arc::new(move || *read.lock().unwrap());
        let (reasons, mut received) = mpsc::channel(1);
        let watch = tokio::spawn(on_wake(sleep, clock, reasons));
        assert_eq!(asks.recv().await, Some(TICK));
        *now.lock().unwrap() = (start.0 + TICK, start.1 + TICK);
        wake.notify_one();
        assert_eq!(asks.recv().await, Some(TICK));
        assert!(received.try_recv().is_err());
        *now.lock().unwrap() = (start.0 + TICK * 2, start.1 + Duration::from_secs(3_600));
        wake.notify_one();
        assert_eq!(received.recv().await, Some(CheckReason::Wake));
        watch.abort();
    }

    fn asker(path: std::path::PathBuf) -> impl Fn(String) -> Pin<Box<dyn Future<Output = String> + Send>> {
        move |request: String| {
            let path = path.clone();
            Box::pin(async move {
                use tokio::io::{AsyncReadExt, AsyncWriteExt};
                let mut stream = tokio::net::UnixStream::connect(path).await.unwrap();
                stream.write_all(request.as_bytes()).await.unwrap();
                let mut answer = String::new();
                stream.read_to_string(&mut answer).await.unwrap();
                answer
            })
        }
    }

    #[tokio::test]
    async fn the_update_check_socket_answers_only_its_owner() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().unwrap();
        std::fs::set_permissions(directory.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = directory.path().join(UPDATE_CHECK_SOCKET);
        let _listener = bind_pokes(&path).unwrap();
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
    }

    #[tokio::test]
    async fn the_update_check_socket_opens_once_the_daemon_has_made_its_folder() {
        let home = tempfile::tempdir().unwrap();
        let folder = home.path().join("data");
        let path = folder.join(UPDATE_CHECK_SOCKET);
        let made = folder.clone();
        let sleep: Sleep = Arc::new(move |_| {
            std::fs::create_dir(&made).unwrap();
            Box::pin(async {})
        });
        bind_pokes_once_there(&path, sleep).await.unwrap();
        assert!(path.exists());
    }

    #[tokio::test]
    async fn a_poke_on_the_update_check_socket_fires_a_check_and_nothing_else_does() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join(UPDATE_CHECK_SOCKET);
        std::fs::write(&path, "stale").unwrap();
        let (reasons, mut received) = mpsc::channel(1);
        let (owner, _, _) = world(false);
        let served = tokio::spawn(serve_requests(bind_pokes(&path).unwrap(), reasons, owner));
        let ask = asker(path.clone());
        let other = ask("GET /native/update-check HTTP/1.1\r\nHost: localhost\r\n\r\n".into()).await;
        assert!(other.starts_with("HTTP/1.1 404"), "{other}");
        assert!(received.try_recv().is_err());
        let poked = ask("POST /native/update-check HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\n\r\n".into()).await;
        assert!(poked.starts_with("HTTP/1.1 202"), "{poked}");
        assert_eq!(received.recv().await, Some(CheckReason::Poke));
        served.abort();
    }

    fn body_of(answer: &str) -> serde_json::Value {
        serde_json::from_str(&answer[answer.find("\r\n\r\n").unwrap() + 4..]).unwrap()
    }

    #[tokio::test]
    async fn the_daemons_install_request_installs_the_offer_as_the_install_press_does_and_waits_for_idle() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join(UPDATE_CHECK_SOCKET);
        let (reasons, _received) = mpsc::channel(1);
        let (owner, backend, restarts) = world(false);
        let token = staged(&owner).await;
        backend.hold_gate.held.store(true, Ordering::SeqCst);
        let served = tokio::spawn(serve_requests(bind_pokes(&path).unwrap(), reasons, owner.clone()));
        let ask = asker(path.clone());
        let state = ask("GET /native/update-state HTTP/1.1\r\nHost: tend.local\r\n\r\n".into()).await;
        assert!(state.starts_with("HTTP/1.1 200"), "{state}");
        assert_eq!(body_of(&state)["token"], token.as_str());
        let early = ask("POST /native/update-switch HTTP/1.1\r\nHost: tend.local\r\n\r\n".into()).await;
        assert!(early.starts_with("HTTP/1.1 409") && early.ends_with("Only an update that waits can switch now."), "{early}");
        let installed = ask(format!("POST /native/update-install/{token} HTTP/1.1\r\nHost: tend.local\r\n\r\n")).await;
        assert!(installed.starts_with("HTTP/1.1 200"), "{installed}");
        assert_eq!(body_of(&installed)["phase"], "waiting");
        until(&owner, |_| !backend.holds.lock().unwrap().is_empty()).await;
        assert_eq!(*backend.holds.lock().unwrap(), [Hold::WhenIdle]);
        assert_eq!(owner.read().unwrap().phase, Phase::Waiting);
        let again = ask(format!("POST /native/update-install/{token} HTTP/1.1\r\nHost: tend.local\r\n\r\n")).await;
        assert!(again.starts_with("HTTP/1.1 409") && again.ends_with("An update operation is already active."), "{again}");
        let switched = ask("POST /native/update-switch HTTP/1.1\r\nHost: tend.local\r\n\r\n".into()).await;
        assert!(switched.starts_with("HTTP/1.1 200"), "{switched}");
        backend.install_gate.release();
        while restarts.load(Ordering::SeqCst) == 0 {
            tokio::task::yield_now().await;
        }
        assert_eq!(*backend.holds.lock().unwrap(), [Hold::WhenIdle, Hold::Forced]);
        served.abort();
    }

    #[test]
    fn only_the_named_update_routes_are_requests() {
        assert_eq!(request_of(b"POST /native/update-install/update-3 HTTP/1.1\r\n\r\n"), Some(Request::Install("update-3".into())));
        assert_eq!(request_of(b"POST /native/update-install/ HTTP/1.1\r\n\r\n"), None);
        assert_eq!(request_of(b"POST /native/update-install/a%20b HTTP/1.1\r\n\r\n"), None);
        assert_eq!(request_of(b"GET /native/update-install/update-3 HTTP/1.1\r\n\r\n"), None);
        assert_eq!(request_of(b"POST /native/update-state HTTP/1.1\r\n\r\n"), None);
    }

    #[tokio::test]
    async fn every_scheduled_check_downloads_and_stages_an_offered_build_and_none_refreshes() {
        for reason in [CheckReason::Interval, CheckReason::Wake, CheckReason::Poke] {
            let (owner, backend, restarts) = world(false);
            scheduled(owner.clone())(reason).await.unwrap();
            let ready = until(&owner, |state| !matches!(state.phase, Phase::Checking | Phase::Downloading | Phase::Staging)).await;
            assert_eq!(ready.phase, Phase::Staged, "{reason:?}");
            assert!(backend.holds.lock().unwrap().is_empty(), "{reason:?}");
            assert_eq!(restarts.load(Ordering::SeqCst), 0, "{reason:?}");
        }
    }

    #[tokio::test]
    async fn each_reason_runs_one_check() {
        let checks = Arc::new(AtomicUsize::new(0));
        let counted = checks.clone();
        let (reasons, received) = mpsc::channel(4);
        reasons.send(CheckReason::Interval).await.unwrap();
        reasons.send(CheckReason::Poke).await.unwrap();
        drop(reasons);
        drive_checks(
            move |_| {
                counted.fetch_add(1, Ordering::SeqCst);
                async { Err::<Snapshot, String>("An update operation is already active.".into()) }
            },
            received,
        )
        .await;
        assert_eq!(checks.load(Ordering::SeqCst), 2);
    }

}
