
use super::http_head::header_end;
use super::rearm::{SLEEP_GAP, TICK, WakeDetector};
use super::updater::{Asked, Backend, Snapshot, Updater};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::mpsc;

pub const UPDATE_CHECK_SOCKET: &str = "update-check.sock";
const UPDATE_CHECK_REQUEST: &[u8] = b"POST /native/update-check HTTP/1.";
const CHECK_EVERY: Duration = Duration::from_secs(10 * 60);

pub type Sleep = Arc<dyn Fn(Duration) -> Pin<Box<dyn Future<Output = ()> + Send>> + Send + Sync>;
pub type Clock = Arc<dyn Fn() -> (Instant, SystemTime) + Send + Sync>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CheckReason {
    Interval,
    Wake,
    Poke,
}

fn offer_check(reasons: &mpsc::Sender<CheckReason>, reason: CheckReason) -> bool {
    !matches!(reasons.try_send(reason), Err(mpsc::error::TrySendError::Closed(_)))
}

pub async fn every(interval: Duration, sleep: Sleep, reasons: mpsc::Sender<CheckReason>) {
    while offer_check(&reasons, CheckReason::Interval) {
        sleep(interval).await;
    }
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

async fn answer_poke(mut stream: tokio::net::UnixStream, reasons: mpsc::Sender<CheckReason>) {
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
    let answer: &[u8] = if read.is_ok_and(|read| read.is_ok()) && head.starts_with(UPDATE_CHECK_REQUEST) && header_end(&head).is_some() {
        if offer_check(&reasons, CheckReason::Poke) {
            b"HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        } else {
            b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        }
    } else {
        b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    };
    stream.write_all(answer).await.ok();
}

pub async fn serve_pokes(listener: tokio::net::UnixListener, reasons: mpsc::Sender<CheckReason>) {
    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                tokio::spawn(answer_poke(stream, reasons.clone()));
            }
            Err(error) => {
                eprintln!("[tend shell] the update-check socket stopped accepting: {error}");
                return;
            }
        }
    }
}

pub async fn drive_checks<F: Future<Output = Result<Snapshot, String>>>(check: impl Fn() -> F, mut reasons: mpsc::Receiver<CheckReason>) {
    while let Some(reason) = reasons.recv().await {
        if let Err(message) = check().await {
            eprintln!("[tend shell] the update check ({reason:?}) did not start: {message}");
        }
    }
}

fn bind_pokes(path: &Path) -> std::io::Result<tokio::net::UnixListener> {
    match std::fs::remove_file(path) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    tokio::net::UnixListener::bind(path)
}

pub fn start_checks<B: Backend>(owner: Arc<Updater<B>>, poke_socket: PathBuf) {
    let (reasons, received) = mpsc::channel(1);
    let sleep: Sleep = Arc::new(|duration| Box::pin(tokio::time::sleep(duration)));
    let clock: Clock = Arc::new(|| (Instant::now(), SystemTime::now()));
    tauri::async_runtime::spawn(every(CHECK_EVERY, sleep.clone(), reasons.clone()));
    tauri::async_runtime::spawn(on_wake(sleep, clock, reasons.clone()));
    tauri::async_runtime::spawn(async move {
        match bind_pokes(&poke_socket) {
            Ok(listener) => serve_pokes(listener, reasons).await,
            Err(error) => eprintln!("[tend shell] {} could not be opened: {error}", poke_socket.display()),
        }
    });
    tauri::async_runtime::spawn(drive_checks(
        move || {
            let owner = owner.clone();
            async move { owner.check(Asked::Schedule).await }
        },
        received,
    ));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicUsize, Ordering};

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
        let timer = tokio::spawn(every(CHECK_EVERY, sleep, reasons));
        assert_eq!(received.recv().await, Some(CheckReason::Interval));
        assert_eq!(asks.recv().await, Some(Duration::from_secs(600)));
        assert!(received.try_recv().is_err());
        wake.notify_one();
        assert_eq!(received.recv().await, Some(CheckReason::Interval));
        timer.abort();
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

    #[tokio::test]
    async fn a_poke_on_the_update_check_socket_fires_a_check_and_nothing_else_does() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join(UPDATE_CHECK_SOCKET);
        std::fs::write(&path, "stale").unwrap();
        let (reasons, mut received) = mpsc::channel(1);
        let served = tokio::spawn(serve_pokes(bind_pokes(&path).unwrap(), reasons));
        let ask = |request: &'static str| {
            let path = path.clone();
            async move {
                let mut stream = tokio::net::UnixStream::connect(path).await.unwrap();
                stream.write_all(request.as_bytes()).await.unwrap();
                let mut answer = String::new();
                stream.read_to_string(&mut answer).await.unwrap();
                answer
            }
        };
        let other = ask("GET /native/update-check HTTP/1.1\r\nHost: localhost\r\n\r\n").await;
        assert!(other.starts_with("HTTP/1.1 404"), "{other}");
        assert!(received.try_recv().is_err());
        let poked = ask("POST /native/update-check HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\n\r\n").await;
        assert!(poked.starts_with("HTTP/1.1 202"), "{poked}");
        assert_eq!(received.recv().await, Some(CheckReason::Poke));
        served.abort();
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
            move || {
                counted.fetch_add(1, Ordering::SeqCst);
                async { Err::<Snapshot, String>("An update operation is already active.".into()) }
            },
            received,
        )
        .await;
        assert_eq!(checks.load(Ordering::SeqCst), 2);
    }

}
