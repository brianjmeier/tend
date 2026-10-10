
use super::http_head::{header_end, parse_response_head};
use super::uds::{DaemonMethod, DaemonRequest, round_trip_classified};
use super::updater::{Hold, HoldFailure, Holding, Waited, Waiting};
use std::io::{Read, Write};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const HOLD_KEEPALIVE: Duration = Duration::from_secs(15);
const HOLD_LINE_CAP: usize = 4096;

pub struct DaemonUpdatePermit {
    _stream: UnixStream,
    socket_path: PathBuf,
    lease: String,
}

#[derive(Debug, PartialEq, Eq)]
enum HoldLine {
    Waiting(Waiting),
    Ready(String),
}

#[derive(Default)]
struct HoldLines {
    pending: Vec<u8>,
}

fn is_lease(value: &str) -> bool {
    value.len() == 36 && value.bytes().enumerate().all(|(at, byte)|
        if matches!(at, 8 | 13 | 18 | 23) { byte == b'-' } else { byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase() })
}

fn hold_line(line: &str) -> Option<HoldLine> {
    if let Some(lease) = line.strip_prefix("ready ") {
        return is_lease(lease).then(|| HoldLine::Ready(lease.to_owned()));
    }
    let waiting = line.strip_prefix("waiting ")?;
    if let Some(machine) = waiting.strip_prefix("for ").and_then(|rest| rest.strip_suffix("'s deploy")) {
        return (!machine.is_empty() && !machine.contains(' ')).then(|| HoldLine::Waiting(Waiting { conversations: 0, remote: 0, deploy: Some(machine.to_owned()) }));
    }
    let mut words = waiting.split(' ');
    let (Some(conversations), Some(remote), Some(deploy), None) = (words.next(), words.next(), words.next(), words.next()) else { return None };
    Some(HoldLine::Waiting(Waiting {
        conversations: conversations.parse().ok()?,
        remote: remote.parse().ok()?,
        deploy: match deploy {
            "" => return None,
            "none" => None,
            machine => Some(machine.to_owned()),
        },
    }))
}

impl HoldLines {
    fn push(&mut self, bytes: &[u8]) -> Result<Vec<HoldLine>, String> {
        let mut lines = Vec::new();
        for &byte in bytes {
            if byte != b'\n' {
                if self.pending.len() >= HOLD_LINE_CAP {
                    return Err(HOLD_UNREADABLE.into());
                }
                self.pending.push(byte);
                continue;
            }
            let line = std::str::from_utf8(&self.pending).ok().and_then(hold_line).ok_or_else(|| HOLD_UNREADABLE.to_string())?;
            self.pending.clear();
            lines.push(line);
        }
        Ok(lines)
    }
}

const HOLD_UNAVAILABLE: &str = "The hosting daemon could not be reached for the update safety check.";
const HOLD_UNREADABLE: &str = "The hosting daemon answered the update hold with something Tend cannot read.";
const HOLD_SILENT: &str = "The hosting daemon stopped answering while the update waited.";

enum HoldBody {
    Chunked,
    Raw,
}

fn hold_read_failure(error: std::io::Error) -> HoldFailure {
    match error.kind() {
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut => HoldFailure::Refused(HOLD_SILENT.into()),
        _ => HoldFailure::ReCheck,
    }
}

fn read_hold_piece(stream: &mut impl Read, body: &HoldBody) -> Result<Option<Vec<u8>>, HoldFailure> {
    match body {
        HoldBody::Raw => {
            let mut piece = vec![0u8; 512];
            let read = stream.read(&mut piece).map_err(hold_read_failure)?;
            piece.truncate(read);
            Ok((read != 0).then_some(piece))
        }
        HoldBody::Chunked => {
            let mut length = Vec::new();
            let mut byte = [0u8; 1];
            while !length.ends_with(b"\r\n") {
                if length.len() >= 18 {
                    return Err(HoldFailure::Refused(HOLD_UNREADABLE.into()));
                }
                if stream.read(&mut byte).map_err(hold_read_failure)? == 0 {
                    return Ok(None);
                }
                length.push(byte[0]);
            }
            let size = std::str::from_utf8(&length[..length.len() - 2]).ok()
                .and_then(|line| usize::from_str_radix(line, 16).ok())
                .filter(|size| *size <= HOLD_LINE_CAP)
                .ok_or_else(|| HoldFailure::Refused(HOLD_UNREADABLE.into()))?;
            if size == 0 {
                return Ok(None);
            }
            let mut piece = vec![0u8; size + 2];
            stream.read_exact(&mut piece).map_err(hold_read_failure)?;
            if !piece.ends_with(b"\r\n") {
                return Err(HoldFailure::Refused(HOLD_UNREADABLE.into()));
            }
            piece.truncate(size);
            Ok(Some(piece))
        }
    }
}

struct HoldCancel(Option<UnixStream>);

impl HoldCancel {
    fn disarm(mut self) {
        self.0 = None;
    }
}

impl Drop for HoldCancel {
    fn drop(&mut self) {
        if let Some(stream) = self.0.take() {
            let _closed = stream.shutdown(std::net::Shutdown::Both);
        }
    }
}

fn hold_route(hold: Hold) -> &'static str {
    match hold {
        Hold::WhenIdle => "/v1/update/hold-when-idle",
        Hold::Forced => "/v1/update/force-hold",
    }
}

pub fn hold_when_idle(socket_path: PathBuf, hold: Hold, keepalive: Duration, waited: Waited) -> Holding<DaemonUpdatePermit> {
    Box::pin(async move {
        let unavailable = || HoldFailure::Refused(HOLD_UNAVAILABLE.into());
        let stream = UnixStream::connect(&socket_path).map_err(|_| unavailable())?;
        let cancel = HoldCancel(Some(stream.try_clone().map_err(|_| unavailable())?));
        let held = tauri::async_runtime::spawn_blocking(move || open_update_hold(stream, &socket_path, hold, keepalive, &*waited))
            .await
            .map_err(|error| HoldFailure::Refused(format!("The update safety check stopped: {error}")))?;
        if held.is_ok() {
            cancel.disarm();
        }
        held
    })
}

fn open_update_hold(mut stream: UnixStream, socket_path: &Path, hold: Hold, keepalive: Duration, waited: &dyn Fn(Waiting)) -> Result<DaemonUpdatePermit, HoldFailure> {
    let unavailable = || HoldFailure::Refused(HOLD_UNAVAILABLE.into());
    stream.set_read_timeout(Some(keepalive)).map_err(|_| unavailable())?;
    stream.set_write_timeout(Some(Duration::from_secs(2))).map_err(|_| unavailable())?;
    stream.write_all(format!("GET {} HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n", hold_route(hold)).as_bytes())
        .map_err(|_| unavailable())?;
    let mut header = Vec::new();
    let mut byte = [0u8; 1];
    while header_end(&header).is_none() {
        if header.len() >= 8 * 1024 || stream.read_exact(&mut byte).is_err() { return Err(unavailable()) }
        header.push(byte[0]);
    }
    let head = parse_response_head(&header).map_err(|_| unavailable())?;
    if head.status != 200 {
        let mut body = vec![0u8; head.content_length.unwrap_or(0).min(4096) as usize];
        let _read = stream.read_exact(&mut body);
        let message = serde_json::from_slice::<serde_json::Value>(&body).ok()
            .and_then(|value| value.get("error")?.get("message")?.as_str().map(str::to_owned));
        return Err(HoldFailure::Refused(message.unwrap_or_else(|| "The hosting daemon postponed the update.".into())));
    }
    if head.content_type.as_deref() != Some("application/x-tend-update-hold") || head.content_length.is_some() {
        return Err(unavailable());
    }
    let body = match head.transfer_encoding.as_deref() {
        Some(encoding) if encoding.eq_ignore_ascii_case("chunked") => HoldBody::Chunked,
        Some(_) => return Err(unavailable()),
        None => HoldBody::Raw,
    };
    let mut lines = HoldLines::default();
    loop {
        let Some(piece) = read_hold_piece(&mut stream, &body)? else { return Err(HoldFailure::ReCheck) };
        for line in lines.push(&piece).map_err(HoldFailure::Refused)? {
            match line {
                HoldLine::Waiting(waiting) => waited(waiting),
                HoldLine::Ready(lease) => {
                    stream.set_read_timeout(None).map_err(|_| unavailable())?;
                    return Ok(DaemonUpdatePermit { _stream: stream, socket_path: socket_path.to_path_buf(), lease });
                }
            }
        }
    }
}

impl DaemonUpdatePermit {
    pub fn commit(&self) -> impl FnOnce() -> Result<(), String> + Send + 'static {
        let socket_path = self.socket_path.clone();
        let lease = self.lease.clone();
        move || commit_update_hold(&socket_path, &lease)
    }
}

fn commit_update_hold(socket_path: &Path, lease: &str) -> Result<(), String> {
    let request = DaemonRequest {
        method: DaemonMethod::Post,
        path: "/v1/rpc/updates.commit".into(),
        body: Some(format!("{{\"lease\":\"{lease}\"}}").into_bytes()),
        diagnostics: Default::default(),
    };
    let answer = round_trip_classified(socket_path, &request, Duration::from_secs(3))
        .map_err(|_| "The daemon did not answer the committed update.".to_string())?;
    if answer.status == 200 { Ok(()) } else { Err("The daemon refused the committed update.".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::net::UnixListener;
    use std::sync::{Arc, Mutex};
    use std::time::Instant;
    use tokio::sync::mpsc;

    const LEASE: &str = "00000000-0000-4000-8000-000000000000";

    fn hold_daemon(name: &str, answer: impl FnOnce(&mut std::os::unix::net::UnixStream) + Send + 'static) -> (PathBuf, std::thread::JoinHandle<usize>) {
        hold_daemon_at(name, "/v1/update/hold-when-idle", answer)
    }

    fn hold_daemon_at(name: &str, route: &'static str, answer: impl FnOnce(&mut std::os::unix::net::UnixStream) + Send + 'static) -> (PathBuf, std::thread::JoinHandle<usize>) {
        let directory = std::env::temp_dir().join(format!("tend-update-hold-{name}-{}", std::process::id()));
        let _fresh = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        let socket = directory.join("daemon.sock");
        let listener = UnixListener::bind(&socket).unwrap();
        let served = std::thread::spawn(move || {
            let (mut client, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut byte = [0u8; 1];
            while !request.ends_with(b"\r\n\r\n") {
                client.read_exact(&mut byte).unwrap();
                request.push(byte[0]);
            }
            assert!(request.starts_with(format!("GET {route} HTTP/1.1\r\n").as_bytes()));
            client.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/x-tend-update-hold\r\nTransfer-Encoding: chunked\r\n\r\n").unwrap();
            answer(&mut client);
            client.read(&mut byte).unwrap_or(0)
        });
        (socket, served)
    }

    fn chunk(client: &mut std::os::unix::net::UnixStream, text: &str) {
        client.write_all(format!("{:x}\r\n{text}\r\n", text.len()).as_bytes()).unwrap();
    }

    fn held(socket: &Path, keepalive: Duration, waited: &dyn Fn(Waiting)) -> Result<DaemonUpdatePermit, HoldFailure> {
        open_update_hold(UnixStream::connect(socket).unwrap(), socket, Hold::WhenIdle, keepalive, waited)
    }

    #[tokio::test]
    async fn canceling_a_waiting_hold_closes_its_socket_so_the_daemon_sees_the_end() {
        let (socket, served) = hold_daemon("cancel", |client| chunk(client, "waiting 1 0 none\n"));
        let (said, mut heard) = mpsc::unbounded_channel();
        let waiting = tokio::spawn(hold_when_idle(socket.clone(), Hold::WhenIdle, HOLD_KEEPALIVE, Arc::new(move |waiting| { let _sent = said.send(waiting); })));
        assert_eq!(heard.recv().await, Some(Waiting { conversations: 1, remote: 0, deploy: None }));
        waiting.abort();
        assert!(waiting.await.is_err_and(|error| error.is_cancelled()));
        let (ended, end) = std::sync::mpsc::channel();
        std::thread::spawn(move || ended.send(served.join().unwrap()));
        assert_eq!(end.recv_timeout(Duration::from_secs(5)), Ok(0));
        cleanup(&socket);
    }

    fn cleanup(socket: &Path) {
        std::fs::remove_dir_all(socket.parent().unwrap()).unwrap();
    }

    #[test]
    fn switch_now_asks_the_daemon_for_the_forced_hold_and_reads_its_deploy_wait() {
        let (socket, served) = hold_daemon_at("forced", "/v1/update/force-hold", |client| {
            chunk(client, "waiting for dev-brian's deploy\n");
            chunk(client, &format!("ready {LEASE}\n"));
        });
        let waits = Mutex::new(Vec::new());
        let permit = open_update_hold(UnixStream::connect(&socket).unwrap(), &socket, Hold::Forced, HOLD_KEEPALIVE, &|waiting| waits.lock().unwrap().push(waiting)).unwrap();
        assert_eq!(permit.lease, LEASE);
        assert_eq!(*waits.lock().unwrap(), [Waiting { conversations: 0, remote: 0, deploy: Some("dev-brian".into()) }]);
        drop(permit);
        assert_eq!(served.join().unwrap(), 0);
        cleanup(&socket);
    }

    #[test]
    fn update_hold_keeps_the_socket_open_until_the_permit_is_dropped() {
        let (socket, served) = hold_daemon("open", |client| chunk(client, &format!("ready {LEASE}\n")));
        let permit = held(&socket, HOLD_KEEPALIVE, &|_| {}).unwrap();
        assert_eq!(permit.lease, LEASE);
        drop(permit);
        assert_eq!(served.join().unwrap(), 0);
        cleanup(&socket);
    }

    #[test]
    fn the_hold_line_parser_joins_a_line_split_across_chunks_and_reads_both_waits() {
        let mut lines = HoldLines::default();
        assert_eq!(lines.push(b"wait").unwrap(), []);
        assert_eq!(
            lines.push(b"ing 1 2 dev-brian\nwaiting for dev-brian's deploy\nwaiting 0 0 none\nrea").unwrap(),
            [
                HoldLine::Waiting(Waiting { conversations: 1, remote: 2, deploy: Some("dev-brian".into()) }),
                HoldLine::Waiting(Waiting { conversations: 0, remote: 0, deploy: Some("dev-brian".into()) }),
                HoldLine::Waiting(Waiting { conversations: 0, remote: 0, deploy: None }),
            ]
        );
        assert_eq!(lines.push(format!("dy {LEASE}\n").as_bytes()).unwrap(), [HoldLine::Ready(LEASE.into())]);
        for garbage in ["waiting 1 2\n", "waiting one 2 none\n", "ready 42\n", "hello\n", "waiting for 's deploy\n"] {
            assert!(HoldLines::default().push(garbage.as_bytes()).is_err(), "{garbage}");
        }
    }

    #[test]
    fn the_hold_reports_each_wait_and_a_line_split_across_chunks_until_ready() {
        let (socket, served) = hold_daemon("waits", |client| {
            chunk(client, "waiting 1 0 dev-");
            chunk(client, "brian\nwaiting 0 0 none\n");
            chunk(client, &format!("ready {LEASE}\n"));
        });
        let seen = Mutex::new(Vec::new());
        let permit = held(&socket, HOLD_KEEPALIVE, &|waiting| seen.lock().unwrap().push(waiting)).unwrap();
        assert_eq!(permit.lease, LEASE);
        assert_eq!(
            *seen.lock().unwrap(),
            [
                Waiting { conversations: 1, remote: 0, deploy: Some("dev-brian".into()) },
                Waiting { conversations: 0, remote: 0, deploy: None },
            ]
        );
        drop(permit);
        served.join().unwrap();
        cleanup(&socket);
    }

    #[test]
    fn each_waiting_line_resets_the_keepalive_and_silence_past_it_stops_the_hold() {
        let keepalive = Duration::from_millis(300);
        let (socket, served) = hold_daemon("keepalive", |client| {
            for _ in 0..4 {
                chunk(client, "waiting 1 0 none\n");
                std::thread::sleep(Duration::from_millis(150));
            }
            chunk(client, &format!("ready {LEASE}\n"));
        });
        let started = Instant::now();
        let permit = held(&socket, keepalive, &|_| {}).unwrap();
        assert!(started.elapsed() > keepalive);
        drop(permit);
        served.join().unwrap();
        cleanup(&socket);

        let (socket, served) = hold_daemon("silent", |client| {
            chunk(client, "waiting 1 0 none\n");
            std::thread::sleep(Duration::from_millis(600));
        });
        let silent = held(&socket, keepalive, &|_| {}).err();
        assert_eq!(silent, Some(HoldFailure::Refused(HOLD_SILENT.into())));
        served.join().unwrap();
        cleanup(&socket);
    }

    #[test]
    fn a_hold_the_daemon_ends_before_ready_asks_for_a_recheck() {
        let (socket, served) = hold_daemon("ended", |client| {
            chunk(client, "waiting 1 0 none\n");
            client.write_all(b"0\r\n\r\n").unwrap();
        });
        assert_eq!(held(&socket, HOLD_KEEPALIVE, &|_| {}).err(), Some(HoldFailure::ReCheck));
        served.join().unwrap();
        cleanup(&socket);

        let (socket, served) = hold_daemon("closed", |client| {
            chunk(client, "waiting 1 0 none\n");
            client.shutdown(std::net::Shutdown::Both).unwrap();
        });
        assert_eq!(held(&socket, HOLD_KEEPALIVE, &|_| {}).err(), Some(HoldFailure::ReCheck));
        served.join().unwrap();
        cleanup(&socket);
    }

}
