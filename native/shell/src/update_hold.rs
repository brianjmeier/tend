use crate::door::{self, Called, Door};
use crate::http_head::{header_end, parse_response_head};
use crate::updater::{Hold, HoldFailure, Holding, Waited, Waiting, Work};
use std::io::{Read, Write};
use std::os::unix::net::UnixStream;
use std::time::Duration;

pub const HOLD_KEEPALIVE: Duration = Duration::from_secs(15);
const COMMIT_BOUND: Duration = Duration::from_secs(3);
const HOLD_LINE_CAP: usize = 4096;

pub struct DaemonUpdatePermit {
    _stream: UnixStream,
    door: Door,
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

fn unavailable() -> HoldFailure {
    HoldFailure::Refused(HOLD_UNAVAILABLE.into())
}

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

fn credential_of(door: &Door) -> Option<String> {
    let credential = std::fs::read_to_string(&door.credential).ok()?;
    let credential = credential.trim();
    (!credential.is_empty()).then(|| credential.to_owned())
}

pub fn hold_when_idle(door: Door, hold: Hold, keepalive: Duration, waited: Waited) -> Holding<DaemonUpdatePermit> {
    Box::pin(async move {
        let stream = UnixStream::connect(&door.socket).map_err(|_| unavailable())?;
        let cancel = HoldCancel(Some(stream.try_clone().map_err(|_| unavailable())?));
        let held = tauri::async_runtime::spawn_blocking(move || open_update_hold(stream, door, hold, keepalive, &*waited))
            .await
            .map_err(|error| HoldFailure::Refused(format!("The update safety check stopped: {error}")))?;
        if held.is_ok() {
            cancel.disarm();
        }
        held
    })
}

fn open_update_hold(mut stream: UnixStream, door: Door, hold: Hold, keepalive: Duration, waited: &dyn Fn(Waiting)) -> Result<DaemonUpdatePermit, HoldFailure> {
    let credential = credential_of(&door).ok_or_else(unavailable)?;
    stream.set_read_timeout(Some(keepalive)).map_err(|_| unavailable())?;
    stream.set_write_timeout(Some(Duration::from_secs(2))).map_err(|_| unavailable())?;
    stream.write_all(format!("GET {} HTTP/1.1\r\nHost: tend.local\r\nAuthorization: Bearer {credential}\r\nConnection: keep-alive\r\n\r\n", hold_route(hold)).as_bytes())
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
            .and_then(|value| value.get("error")?.get("why")?.as_str().map(str::to_owned));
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
                    return Ok(DaemonUpdatePermit { _stream: stream, door, lease });
                }
            }
        }
    }
}

pub enum UpdatePermit {
    Daemon(DaemonUpdatePermit),
    NoDaemon,
}

impl UpdatePermit {
    pub fn commit(&self) -> Work<()> {
        match self {
            Self::Daemon(permit) => permit.commit(),
            Self::NoDaemon => Box::pin(async { Ok(()) }),
        }
    }
}

impl DaemonUpdatePermit {
    pub fn commit(&self) -> Work<()> {
        let door = self.door.clone();
        let body = serde_json::json!({ "lease": self.lease }).to_string();
        Box::pin(async move {
            match tokio::time::timeout(COMMIT_BOUND, door::call(&door, "updates.commit", body)).await {
                Ok(Called::Answered { status: 200, .. }) => Ok(()),
                Ok(Called::Answered { .. } | Called::Refused { .. }) => Err("The daemon refused the committed update.".into()),
                Ok(Called::Unreachable) | Err(_) => Err("The daemon did not answer the committed update.".into()),
            }
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::*;
    use std::os::unix::net::UnixListener;
    use std::sync::{Arc, Mutex};
    use std::time::Instant;
    use tokio::sync::mpsc;

    const LEASE: &str = "00000000-0000-4000-8000-000000000000";

    use std::path::{Path, PathBuf};

    const CREDENTIAL: &str = "the-app-credential";

    fn hold_daemon(name: &str, answer: impl FnOnce(&mut std::os::unix::net::UnixStream) + Send + 'static) -> (PathBuf, std::thread::JoinHandle<usize>) {
        hold_daemon_at(name, "/v1/update/hold-when-idle", answer)
    }

    fn hold_daemon_at(name: &str, route: &'static str, answer: impl FnOnce(&mut std::os::unix::net::UnixStream) + Send + 'static) -> (PathBuf, std::thread::JoinHandle<usize>) {
        let directory = std::env::temp_dir().join(format!("tend-update-hold-{name}-{}", std::process::id()));
        let _fresh = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        let socket = directory.join("daemon.sock");
        std::fs::write(directory.join("app"), format!("{CREDENTIAL}\n")).unwrap();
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
            assert!(String::from_utf8_lossy(&request).contains(&format!("\r\nAuthorization: Bearer {CREDENTIAL}\r\n")));
            client.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/x-tend-update-hold\r\nTransfer-Encoding: chunked\r\n\r\n").unwrap();
            answer(&mut client);
            client.read(&mut byte).unwrap_or(0)
        });
        (socket, served)
    }

    fn chunk(client: &mut std::os::unix::net::UnixStream, text: &str) {
        client.write_all(format!("{:x}\r\n{text}\r\n", text.len()).as_bytes()).unwrap();
    }

    fn door(socket: &Path) -> Door {
        Door { socket: socket.to_path_buf(), credential: socket.with_file_name("app") }
    }

    fn held(socket: &Path, keepalive: Duration, waited: &dyn Fn(Waiting)) -> Result<DaemonUpdatePermit, HoldFailure> {
        open_update_hold(UnixStream::connect(socket).unwrap(), door(socket), Hold::WhenIdle, keepalive, waited)
    }

    #[tokio::test]
    async fn canceling_a_waiting_hold_closes_its_socket_so_the_daemon_sees_the_end() {
        let (socket, served) = hold_daemon("cancel", |client| chunk(client, "waiting 1 0 none\n"));
        let (said, mut heard) = mpsc::unbounded_channel();
        let waiting = tokio::spawn(hold_when_idle(door(&socket), Hold::WhenIdle, HOLD_KEEPALIVE, Arc::new(move |waiting| { let _sent = said.send(waiting); })));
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
            chunk(client, "waiting for dev-ferns's deploy\n");
            chunk(client, &format!("ready {LEASE}\n"));
        });
        let waits = Mutex::new(Vec::new());
        let permit = open_update_hold(UnixStream::connect(&socket).unwrap(), door(&socket), Hold::Forced, HOLD_KEEPALIVE, &|waiting| waits.lock().unwrap().push(waiting)).unwrap();
        assert_eq!(permit.lease, LEASE);
        assert_eq!(*waits.lock().unwrap(), [Waiting { conversations: 0, remote: 0, deploy: Some("dev-ferns".into()) }]);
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
            lines.push(b"ing 1 2 dev-ferns\nwaiting for dev-ferns's deploy\nwaiting 0 0 none\nrea").unwrap(),
            [
                HoldLine::Waiting(Waiting { conversations: 1, remote: 2, deploy: Some("dev-ferns".into()) }),
                HoldLine::Waiting(Waiting { conversations: 0, remote: 0, deploy: Some("dev-ferns".into()) }),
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
            chunk(client, "ferns\nwaiting 0 0 none\n");
            chunk(client, &format!("ready {LEASE}\n"));
        });
        let seen = Mutex::new(Vec::new());
        let permit = held(&socket, HOLD_KEEPALIVE, &|waiting| seen.lock().unwrap().push(waiting)).unwrap();
        assert_eq!(permit.lease, LEASE);
        assert_eq!(
            *seen.lock().unwrap(),
            [
                Waiting { conversations: 1, remote: 0, deploy: Some("dev-ferns".into()) },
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

    fn one_answer(name: &str, answer: &'static str) -> (PathBuf, std::thread::JoinHandle<String>) {
        let directory = std::env::temp_dir().join(format!("tend-update-hold-{name}-{}", std::process::id()));
        let _fresh = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).unwrap();
        let socket = directory.join("daemon.sock");
        std::fs::write(directory.join("app"), format!("{CREDENTIAL}\n")).unwrap();
        let listener = UnixListener::bind(&socket).unwrap();
        let served = std::thread::spawn(move || {
            let (mut client, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut chunk = [0u8; 1024];
            while crate::http_head::header_end(&request).is_none_or(|end| request.len() < end + request_length(&request[..end])) {
                let read = client.read(&mut chunk).unwrap();
                assert!(read > 0);
                request.extend_from_slice(&chunk[..read]);
            }
            client.write_all(answer.as_bytes()).unwrap();
            String::from_utf8_lossy(&request).into_owned()
        });
        (socket, served)
    }

    fn request_length(head: &[u8]) -> usize {
        String::from_utf8_lossy(head)
            .lines()
            .find_map(|line| line.to_ascii_lowercase().strip_prefix("content-length:").map(|value| value.trim().parse().unwrap()))
            .unwrap_or(0)
    }

    #[test]
    fn a_hold_the_daemon_refuses_says_the_daemons_why() {
        let (socket, served) = one_answer(
            "refused",
            "HTTP/1.1 409 Conflict\r\nContent-Type: application/json\r\nContent-Length: 83\r\n\r\n{\"error\":{\"kind\":\"conflict\",\"why\":\"Another update already waits for this daemon.\"}}",
        );
        let refused = held(&socket, HOLD_KEEPALIVE, &|_| {}).err();
        assert_eq!(refused, Some(HoldFailure::Refused("Another update already waits for this daemon.".into())));
        assert!(served.join().unwrap().starts_with("GET /v1/update/hold-when-idle HTTP/1.1\r\n"));
        cleanup(&socket);
    }

    #[tokio::test]
    async fn the_commit_sends_the_lease_to_updates_commit_with_the_apps_credential() {
        let (socket, served) = one_answer("commit", "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}");
        let holding = UnixListener::bind(socket.with_file_name("hold.sock")).unwrap();
        let stream = UnixStream::connect(socket.with_file_name("hold.sock")).unwrap();
        let permit = DaemonUpdatePermit { _stream: stream, door: door(&socket), lease: LEASE.into() };
        assert_eq!(permit.commit().await, Ok(()));
        let request = served.join().unwrap().to_ascii_lowercase();
        assert!(request.starts_with("post /v1/rpc/updates.commit http/1.1\r\n"), "{request}");
        assert!(request.contains(&format!("authorization: bearer {CREDENTIAL}")));
        assert!(request.ends_with(&format!("{{\"lease\":\"{LEASE}\"}}")));
        drop(holding);
        cleanup(&socket);
    }
}
