
use crate::desktop::issue::Issue;
use std::{
    collections::HashMap,
    io::{Read, Write},
    sync::{
        Arc, Mutex, Weak,
        atomic::{AtomicBool, Ordering},
    },
    thread,
};

use serde::Serialize;

const ATTACHMENT_UNAVAILABLE_MESSAGE: &str = "The Tend session attachment is unavailable.";
const MAX_ATTACHMENT_ID_BYTES: usize = 128;
const MAX_INPUT_BYTES: usize = 64 * 1024;
const MAX_TERMINAL_DIMENSION: u16 = 1_000;
const OUTPUT_CHUNK_BYTES: usize = 8 * 1024;

pub type AttachmentIssue = Issue;

pub(crate) const fn attachment_unavailable() -> AttachmentIssue {
    Issue::new("attachment-unavailable", ATTACHMENT_UNAVAILABLE_MESSAGE)
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum NativeAttachmentEvent {
    Chunk { bytes: Vec<u8> },
    Closed,
    Failed { issue: AttachmentIssue },
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct AttachmentSpawnRequest {
    attachment_id: String,
    argv: Vec<String>,
    env: HashMap<String, String>,
    rows: u16,
    cols: u16,
}

type AttachmentKey = String;

fn attachment_key(attachment_id: &str) -> AttachmentKey {
    attachment_id.to_owned()
}

trait AttachmentProcess: Send {
    fn write(&mut self, bytes: &[u8]) -> Result<(), ()>;
    fn resize(&mut self, rows: u16, cols: u16) -> Result<(), ()>;
    fn terminate(&mut self) -> Result<(), ()>;
}

struct SpawnedAttachment {
    reader: Box<dyn Read + Send>,
    process: Box<dyn AttachmentProcess>,
}

trait AttachmentBackend: Send + Sync {
    fn spawn(&self, request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()>;
}

fn attachment_command(
    argv: &[String],
    env: &HashMap<String, String>,
) -> Result<portable_pty::CommandBuilder, ()> {
    let (program, arguments) = argv
        .split_first()
        .filter(|(program, _)| !program.is_empty())
        .ok_or(())?;
    let mut command = portable_pty::CommandBuilder::new(program);
    for argument in arguments {
        command.arg(argument);
    }
    for (name, value) in env {
        command.env(name, value);
    }
    Ok(command)
}

#[derive(Debug, Default)]
struct PortablePtyBackend;

impl AttachmentBackend for PortablePtyBackend {
    fn spawn(&self, request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
        use portable_pty::PtySize;

        let command = attachment_command(&request.argv, &request.env)?;
        let pair = portable_pty::native_pty_system()
            .openpty(PtySize {
                rows: request.rows,
                cols: request.cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|_| ())?;
        let reader = pair.master.try_clone_reader().map_err(|_| ())?;
        let writer = pair.master.take_writer().map_err(|_| ())?;
        let child = pair.slave.spawn_command(command).map_err(|_| ())?;
        Ok(SpawnedAttachment {
            reader,
            process: Box::new(PortablePtyProcess {
                master: pair.master,
                writer,
                child: PtyChild { process: child, terminated: false },
            }),
        })
    }
}

struct PortablePtyProcess {
    child: PtyChild,
    master: Box<dyn portable_pty::MasterPty + Send>,
    writer: Box<dyn Write + Send>,
}

#[derive(Debug)]
struct PtyChild {
    process: Box<dyn portable_pty::Child + Send + Sync>,
    terminated: bool,
}

impl PtyChild {
    fn terminate(&mut self) -> Result<(), ()> {
        if self.terminated { return Ok(()); }
        if self.process.kill().is_ok() || matches!(self.process.try_wait(), Ok(Some(_))) {
            self.terminated = true;
            Ok(())
        } else { Err(()) }
    }
}

impl Drop for PtyChild {
    fn drop(&mut self) {
        if self.terminate().is_err() { eprintln!("{ATTACHMENT_UNAVAILABLE_MESSAGE} Child termination failed."); }
    }
}

impl std::fmt::Debug for PortablePtyProcess {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("PortablePtyProcess")
            .field("terminated", &self.child.terminated)
            .finish_non_exhaustive()
    }
}

impl AttachmentProcess for PortablePtyProcess {
    fn write(&mut self, bytes: &[u8]) -> Result<(), ()> {
        self.writer.write_all(bytes).map_err(|_| ())?;
        self.writer.flush().map_err(|_| ())
    }

    fn resize(&mut self, rows: u16, cols: u16) -> Result<(), ()> {
        self.master
            .resize(portable_pty::PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|_| ())
    }

    fn terminate(&mut self) -> Result<(), ()> {
        self.child.terminate()
    }
}

struct ActiveAttachment {
    cancelled: AtomicBool,
    process: Mutex<Box<dyn AttachmentProcess>>,
}

impl ActiveAttachment {
    fn terminate(&self) -> Result<(), ()> {
        let mut process = self.process
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if self.cancelled.load(Ordering::Acquire) { return Ok(()); }
        process.terminate()?;
        self.cancelled.store(true, Ordering::Release);
        Ok(())
    }
}

struct AttachmentManagerInner {
    backend: Arc<dyn AttachmentBackend>,
    clients: Mutex<AttachmentClients>,
    shutting_down: AtomicBool,
}

#[derive(Default)]
struct AttachmentClients {
    active: HashMap<AttachmentKey, Arc<ActiveAttachment>>,
    reserving: HashMap<AttachmentKey, u64>,
    next_reservation: u64,
}

impl AttachmentClients {
    fn remove_reservation(&mut self, key: &AttachmentKey, reservation: u64) -> bool {
        if self.reserving.get(key) != Some(&reservation) {
            return false;
        }
        self.reserving.remove(key);
        true
    }
}

#[derive(Clone)]
pub struct AttachmentManager {
    inner: Arc<AttachmentManagerInner>,
}

impl AttachmentManager {
    pub fn new() -> Self {
        Self::with_backend_inner(Arc::new(PortablePtyBackend))
    }

    #[cfg(test)]
    fn with_backend(backend: Arc<dyn AttachmentBackend>) -> Self {
        Self::with_backend_inner(backend)
    }

    fn with_backend_inner(backend: Arc<dyn AttachmentBackend>) -> Self {
        Self {
            inner: Arc::new(AttachmentManagerInner {
                backend,
                clients: Mutex::new(AttachmentClients::default()),
                shutting_down: AtomicBool::new(false),
            }),
        }
    }

    pub fn attach(
        &self,
        attachment_id: &str,
        argv: Vec<String>,
        env: HashMap<String, String>,
        rows: u16,
        cols: u16,
        mut send: impl FnMut(NativeAttachmentEvent) -> Result<(), ()> + Send + 'static,
    ) -> Result<(), AttachmentIssue> {
        validate_attachment_id(attachment_id)?;
        validate_argv(&argv)?;
        validate_size(rows, cols)?;
        if self.inner.shutting_down.load(Ordering::Acquire) {
            return Err(attachment_unavailable());
        }
        let key = attachment_key(attachment_id);
        let request = AttachmentSpawnRequest {
            attachment_id: attachment_id.to_owned(),
            argv,
            env,
            rows,
            cols,
        };
        let mut clients = self
            .inner
            .clients
            .lock()
            .map_err(|_| attachment_unavailable())?;
        if self.inner.shutting_down.load(Ordering::Acquire) {
            return Err(attachment_unavailable());
        }
        if clients.active.contains_key(&key) || clients.reserving.contains_key(&key) {
            return Err(attachment_unavailable());
        }
        let reservation = clients
            .next_reservation
            .checked_add(1)
            .ok_or_else(attachment_unavailable)?;
        clients.next_reservation = reservation;
        clients.reserving.insert(key.clone(), reservation);
        drop(clients);

        let spawned = self.inner.backend.spawn(request);
        let spawned = match spawned {
            Ok(spawned) => spawned,
            Err(()) => {
                self.clear_reservation(&key, reservation);
                return Err(attachment_unavailable());
            }
        };
        let active = Arc::new(ActiveAttachment {
            cancelled: AtomicBool::new(false),
            process: Mutex::new(spawned.process),
        });
        let accepted = self
            .inner
            .clients
            .lock()
            .map_err(|_| attachment_unavailable())
            .map(|mut clients| {
                let reserved = clients.remove_reservation(&key, reservation);
                if reserved && !self.inner.shutting_down.load(Ordering::Acquire) {
                    clients.active.insert(key.clone(), active.clone());
                    true
                } else {
                    false
                }
            })?;
        if !accepted {
            if active.terminate().is_err() { eprintln!("{ATTACHMENT_UNAVAILABLE_MESSAGE} Rejected attachment cleanup failed."); }
            return Err(attachment_unavailable());
        }

        let reader_key = key.clone();
        let inner = Arc::downgrade(&self.inner);
        let thread_active = active.clone();
        let spawn_result = thread::Builder::new()
            .name("tend-attachment-reader".into())
            .spawn(move || {
                stream_output(spawned.reader, &thread_active.cancelled, &mut send);
                remove_current(&inner, &reader_key, &thread_active);
            });
        if spawn_result.is_err() {
            remove_current(&Arc::downgrade(&self.inner), &key, &active);
            return Err(attachment_unavailable());
        }
        Ok(())
    }

    pub fn write(&self, attachment_id: &str, bytes: &[u8]) -> Result<(), AttachmentIssue> {
        validate_attachment_id(attachment_id)?;
        if bytes.is_empty() || bytes.len() > MAX_INPUT_BYTES {
            return Err(attachment_unavailable());
        }
        let active = self.active(attachment_id)?;
        active
            .process
            .lock()
            .map_err(|_| attachment_unavailable())?
            .write(bytes)
            .map_err(|_| attachment_unavailable())
    }

    pub fn resize(&self, attachment_id: &str, rows: u16, cols: u16) -> Result<(), AttachmentIssue> {
        validate_attachment_id(attachment_id)?;
        validate_size(rows, cols)?;
        let active = self.active(attachment_id)?;
        active
            .process
            .lock()
            .map_err(|_| attachment_unavailable())?
            .resize(rows, cols)
            .map_err(|_| attachment_unavailable())
    }

    pub fn detach(&self, attachment_id: &str) -> Result<(), AttachmentIssue> {
        validate_attachment_id(attachment_id)?;
        let key = attachment_key(attachment_id);
        let active = {
            let mut clients = self
                .inner
                .clients
                .lock()
                .map_err(|_| attachment_unavailable())?;
            clients.reserving.remove(&key);
            clients.active.get(&key).cloned()
        };
        if let Some(active) = active {
            active.terminate().map_err(|_| attachment_unavailable())?;
            remove_current(&Arc::downgrade(&self.inner), &key, &active);
        }
        Ok(())
    }

    pub fn shutdown(&self) {
        self.inner.shutting_down.store(true, Ordering::Release);
        let active = {
            let mut clients = self
                .inner
                .clients
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let active: Vec<(AttachmentKey, Arc<ActiveAttachment>)> =
                clients.active.iter().map(|(key, active)| (key.clone(), active.clone())).collect();
            clients.reserving.clear();
            active
        };
        for (key, active) in active {
            remove_current(&Arc::downgrade(&self.inner), &key, &active);
        }
    }

    fn active(&self, attachment_id: &str) -> Result<Arc<ActiveAttachment>, AttachmentIssue> {
        self.inner
            .clients
            .lock()
            .map_err(|_| attachment_unavailable())?
            .active
            .get(&attachment_key(attachment_id))
            .cloned()
            .ok_or_else(attachment_unavailable)
    }

    fn clear_reservation(&self, key: &AttachmentKey, reservation: u64) {
        if let Ok(mut clients) = self.inner.clients.lock() {
            clients.remove_reservation(key, reservation);
        }
    }
}

fn is_safe_attachment_id(attachment_id: &str) -> bool {
    let mut bytes = attachment_id.bytes();
    attachment_id.len() <= MAX_ATTACHMENT_ID_BYTES
        && bytes
            .next()
            .is_some_and(|byte| byte.is_ascii_alphanumeric())
        && bytes.all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

fn validate_attachment_id(attachment_id: &str) -> Result<(), AttachmentIssue> {
    if is_safe_attachment_id(attachment_id) {
        Ok(())
    } else {
        Err(attachment_unavailable())
    }
}

fn validate_argv(argv: &[String]) -> Result<(), AttachmentIssue> {
    if argv.first().is_some_and(|program| !program.is_empty()) {
        Ok(())
    } else {
        Err(attachment_unavailable())
    }
}

fn validate_size(rows: u16, cols: u16) -> Result<(), AttachmentIssue> {
    if rows == 0 || cols == 0 || rows > MAX_TERMINAL_DIMENSION || cols > MAX_TERMINAL_DIMENSION {
        Err(attachment_unavailable())
    } else {
        Ok(())
    }
}

fn stream_output(
    mut reader: Box<dyn Read + Send>,
    cancelled: &AtomicBool,
    send: &mut impl FnMut(NativeAttachmentEvent) -> Result<(), ()>,
) {
    let mut buffer = [0_u8; OUTPUT_CHUNK_BYTES];
    loop {
        if cancelled.load(Ordering::Acquire) {
            return;
        }
        let read = reader.read(&mut buffer);
        if cancelled.load(Ordering::Acquire) {
            return;
        }
        match read {
            Ok(0) => {
                #[allow(clippy::let_underscore_must_use, reason = "the channel's receiver has gone; the attachment is already being torn down")]
                let _ = send(NativeAttachmentEvent::Closed);
                return;
            }
            Ok(read) => {
                if send(NativeAttachmentEvent::Chunk {
                    bytes: buffer[..read].to_vec(),
                })
                .is_err()
                {
                    return;
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => {
                #[allow(clippy::let_underscore_must_use, reason = "the channel's receiver has gone; the attachment is already being torn down")]
                let _ = send(NativeAttachmentEvent::Failed {
                    issue: attachment_unavailable(),
                });
                return;
            }
        }
    }
}

fn remove_current(
    inner: &Weak<AttachmentManagerInner>,
    key: &AttachmentKey,
    expected: &Arc<ActiveAttachment>,
) {
    if expected.terminate().is_err() {
        eprintln!("{ATTACHMENT_UNAVAILABLE_MESSAGE} Attachment cleanup failed; its child remains owned.");
        return;
    }
    let Some(inner) = inner.upgrade() else {
        return;
    };
    let mut clients = inner
        .clients
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if clients
        .active
        .get(key)
        .is_some_and(|current| Arc::ptr_eq(current, expected))
    { clients.active.remove(key); }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::let_underscore_must_use, reason = "fixture cleanup, reaping and channel sends in tests are best effort")]
    use std::{
        collections::{HashMap, VecDeque},
        io::{Cursor, Read},
        sync::{Arc, Mutex, mpsc},
        thread,
        time::Duration,
    };

    use serde_json::json;

    use super::{
        attachment_unavailable,
        ATTACHMENT_UNAVAILABLE_MESSAGE, AttachmentBackend, AttachmentIssue, AttachmentManager,
        AttachmentProcess, AttachmentSpawnRequest, NativeAttachmentEvent, OUTPUT_CHUNK_BYTES,
        SpawnedAttachment,
    };
    use crate::desktop::wire_vocabulary;

    #[derive(Clone, Debug)]
    struct FallibleChild { attempts: Arc<Mutex<usize>>, failures: usize, exited: bool }

    impl portable_pty::ChildKiller for FallibleChild {
        fn kill(&mut self) -> std::io::Result<()> {
            let mut attempts = self.attempts.lock().unwrap();
            *attempts += 1;
            if *attempts <= self.failures { Err(std::io::Error::other("kill refused")) }
            else { self.exited = true; Ok(()) }
        }
        fn clone_killer(&self) -> Box<dyn portable_pty::ChildKiller + Send + Sync> { Box::new(self.clone()) }
    }
    impl portable_pty::Child for FallibleChild {
        fn try_wait(&mut self) -> std::io::Result<Option<portable_pty::ExitStatus>> {
            Ok(self.exited.then(|| portable_pty::ExitStatus::with_exit_code(0)))
        }
        fn wait(&mut self) -> std::io::Result<portable_pty::ExitStatus> { Err(std::io::Error::other("not a blocking child")) }
        fn process_id(&self) -> Option<u32> { None }
    }
    fn fallible_child(failures: usize, exited: bool) -> (super::PtyChild, Arc<Mutex<usize>>) {
        let attempts = Arc::new(Mutex::new(0));
        (super::PtyChild { process: Box::new(FallibleChild { attempts: attempts.clone(), failures, exited }), terminated: false }, attempts)
    }
    #[test]
    fn pty_child_retries_a_failed_kill_instead_of_marking_a_live_child_terminated() {
        let (mut child, attempts) = fallible_child(1, false);
        assert!(child.terminate().is_err());
        assert!(!child.terminated);
        assert!(child.terminate().is_ok());
        assert!(child.terminated);
        assert!(child.terminate().is_ok());
        assert_eq!(*attempts.lock().unwrap(), 2);
    }
    #[test]
    fn pty_child_drop_retries_a_failed_explicit_kill() {
        let (mut child, attempts) = fallible_child(1, false);
        assert!(child.terminate().is_err());
        drop(child);
        assert_eq!(*attempts.lock().unwrap(), 2);
    }
    #[test]
    fn pty_child_observes_an_already_exited_child_after_a_kill_refusal() {
        let (mut child, attempts) = fallible_child(usize::MAX, true);
        assert!(child.terminate().is_ok());
        assert!(child.terminated);
        drop(child);
        assert_eq!(*attempts.lock().unwrap(), 1);
    }

    struct StartedTerminationReader { started: Option<mpsc::Sender<()>>, finished: mpsc::Receiver<()> }
    impl Read for StartedTerminationReader {
        fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
            self.started.take().unwrap().send(()).unwrap();
            self.finished.recv().unwrap();
            Ok(0)
        }
    }
    struct RetryTerminationProcess { attempts: Arc<Mutex<usize>>, finished: Option<mpsc::Sender<()>> }
    impl AttachmentProcess for RetryTerminationProcess {
        fn write(&mut self, _: &[u8]) -> Result<(), ()> { Ok(()) }
        fn resize(&mut self, _: u16, _: u16) -> Result<(), ()> { Ok(()) }
        fn terminate(&mut self) -> Result<(), ()> {
            let mut attempts = self.attempts.lock().unwrap();
            *attempts += 1;
            if *attempts == 1 { return Err(()); }
            if let Some(finished) = self.finished.take() { finished.send(()).unwrap(); }
            Ok(())
        }
    }
    struct RetryTerminationBackend { reader: Mutex<Option<StartedTerminationReader>>, attempts: Arc<Mutex<usize>>, finished: Mutex<Option<mpsc::Sender<()>>> }
    impl AttachmentBackend for RetryTerminationBackend {
        fn spawn(&self, _: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
            Ok(SpawnedAttachment { reader: Box::new(self.reader.lock().unwrap().take().ok_or(())?), process: Box::new(RetryTerminationProcess { attempts: self.attempts.clone(), finished: self.finished.lock().unwrap().take() }) })
        }
    }
    fn retry_termination_manager() -> (AttachmentManager, Arc<Mutex<usize>>) {
        let (started, observed) = mpsc::channel();
        let (finished, waits) = mpsc::channel();
        let attempts = Arc::new(Mutex::new(0));
        let manager = AttachmentManager::with_backend(Arc::new(RetryTerminationBackend { reader: Mutex::new(Some(StartedTerminationReader { started: Some(started), finished: waits })), attempts: attempts.clone(), finished: Mutex::new(Some(finished)) }));
        manager.attach("retry", any_argv(), HashMap::new(), 24, 80, |_| Ok(())).unwrap();
        observed.recv_timeout(Duration::from_secs(2)).unwrap();
        (manager, attempts)
    }
    #[test]
    fn detach_retains_failed_termination_for_an_observable_retry() {
        let (manager, attempts) = retry_termination_manager();
        assert!(manager.detach("retry").is_err());
        assert!(manager.resize("retry", 24, 80).is_ok());
        assert!(manager.detach("retry").is_ok());
        assert_eq!(*attempts.lock().unwrap(), 2);
    }
    #[test]
    fn shutdown_retains_failed_termination_for_a_second_shutdown() {
        let (manager, attempts) = retry_termination_manager();
        manager.shutdown();
        assert!(manager.resize("retry", 24, 80).is_ok());
        manager.shutdown();
        assert_eq!(*attempts.lock().unwrap(), 2);
        assert!(manager.resize("retry", 24, 80).is_err());
    }

    fn any_argv() -> Vec<String> {
        vec!["any-terminal".into(), "attach".into(), "session-1".into()]
    }

    #[test]
    fn the_attachment_sentence_matches_the_one_the_renderer_compares_against() {
        for (path, sentence) in wire_vocabulary::renderer_attachment_sentences() {
            assert_eq!(
                sentence, ATTACHMENT_UNAVAILABLE_MESSAGE,
                "{path} spells the attachment failure sentence differently from \
                 ATTACHMENT_UNAVAILABLE_MESSAGE in native/tend-shell/src/desktop/attachment.rs. Rust writes that \
                 sentence and the renderer's hand-rolled decoder requires an exact match, so \
                 whichever side was reworded alone has to be brought back into line."
            );
        }
    }

    #[derive(Debug, Default)]
    struct FakeProcess;

    impl AttachmentProcess for FakeProcess {
        fn write(&mut self, _bytes: &[u8]) -> Result<(), ()> {
            Ok(())
        }

        fn resize(&mut self, _rows: u16, _cols: u16) -> Result<(), ()> {
            Ok(())
        }

        fn terminate(&mut self) -> Result<(), ()> { Ok(()) }
    }

    struct FakeBackend {
        spawned: Arc<Mutex<Vec<AttachmentSpawnRequest>>>,
        output: Vec<u8>,
    }

    struct FailOnceBackend {
        attempts: Arc<Mutex<usize>>,
    }

    #[derive(Clone, Debug, Eq, PartialEq)]
    enum ProcessAction {
        Write(Vec<u8>),
        Resize { rows: u16, cols: u16 },
        Terminate,
    }

    struct UntilTerminatedReader(mpsc::Receiver<()>);

    impl Read for UntilTerminatedReader {
        fn read(&mut self, _buffer: &mut [u8]) -> std::io::Result<usize> {
            let _ = self.0.recv();
            Ok(0)
        }
    }

    #[derive(Debug)]
    struct RecordingProcess {
        actions: Arc<Mutex<Vec<ProcessAction>>>,
        terminate_reader: Option<mpsc::Sender<()>>,
    }

    impl AttachmentProcess for RecordingProcess {
        fn write(&mut self, bytes: &[u8]) -> Result<(), ()> {
            self.actions
                .lock()
                .expect("process actions lock")
                .push(ProcessAction::Write(bytes.to_vec()));
            Ok(())
        }

        fn resize(&mut self, rows: u16, cols: u16) -> Result<(), ()> {
            self.actions
                .lock()
                .expect("process actions lock")
                .push(ProcessAction::Resize { rows, cols });
            Ok(())
        }

        fn terminate(&mut self) -> Result<(), ()> {
            self.actions
                .lock()
                .expect("process actions lock")
                .push(ProcessAction::Terminate);
            if let Some(terminate_reader) = self.terminate_reader.take() {
                let _ = terminate_reader.send(());
            }
            Ok(())
        }
    }

    struct RecordingBackend {
        actions: Arc<Mutex<Vec<ProcessAction>>>,
        spawned: Arc<Mutex<Vec<AttachmentSpawnRequest>>>,
    }

    struct BlockingSpawnBackend {
        actions: Arc<Mutex<Vec<ProcessAction>>>,
        spawn_started: mpsc::Sender<()>,
        release_spawn: Mutex<mpsc::Receiver<()>>,
    }

    struct SequencedBlockingBackend {
        actions: Vec<Arc<Mutex<Vec<ProcessAction>>>>,
        failures: Vec<bool>,
        next_index: Mutex<usize>,
        spawn_started: mpsc::Sender<usize>,
        release_spawns: Mutex<VecDeque<mpsc::Receiver<()>>>,
    }

    #[derive(Debug)]
    struct TerminationNotifier(Option<mpsc::Sender<()>>);

    impl AttachmentProcess for TerminationNotifier {
        fn write(&mut self, _bytes: &[u8]) -> Result<(), ()> {
            Ok(())
        }

        fn resize(&mut self, _rows: u16, _cols: u16) -> Result<(), ()> {
            Ok(())
        }

        fn terminate(&mut self) -> Result<(), ()> {
            if let Some(notify) = self.0.take() {
                let _ = notify.send(());
            }
            Ok(())
        }
    }

    struct OutputThenNotifyBackend(Mutex<Option<mpsc::Sender<()>>>);

    impl AttachmentBackend for OutputThenNotifyBackend {
        fn spawn(&self, _request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
            Ok(SpawnedAttachment {
                reader: Box::new(Cursor::new(vec![1])),
                process: Box::new(TerminationNotifier(
                    self.0.lock().expect("notifier lock").take(),
                )),
            })
        }
    }

    struct FailingReader;

    impl Read for FailingReader {
        fn read(&mut self, _buffer: &mut [u8]) -> std::io::Result<usize> {
            Err(std::io::Error::other("sensitive process failure"))
        }
    }

    struct FailingReaderBackend;

    impl AttachmentBackend for FailingReaderBackend {
        fn spawn(&self, _request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
            Ok(SpawnedAttachment {
                reader: Box::new(FailingReader),
                process: Box::new(FakeProcess),
            })
        }
    }

    impl AttachmentBackend for RecordingBackend {
        fn spawn(&self, request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
            self.spawned
                .lock()
                .expect("spawn record lock")
                .push(request);
            let (terminate_reader, reader) = mpsc::channel();
            Ok(SpawnedAttachment {
                reader: Box::new(UntilTerminatedReader(reader)),
                process: Box::new(RecordingProcess {
                    actions: self.actions.clone(),
                    terminate_reader: Some(terminate_reader),
                }),
            })
        }
    }

    impl AttachmentBackend for BlockingSpawnBackend {
        fn spawn(&self, request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
            if request.attachment_id == "attachment-blocked" {
                self.spawn_started.send(()).map_err(|_| ())?;
                self.release_spawn
                    .lock()
                    .map_err(|_| ())?
                    .recv()
                    .map_err(|_| ())?;
            }
            let (terminate_reader, reader) = mpsc::channel();
            Ok(SpawnedAttachment {
                reader: Box::new(UntilTerminatedReader(reader)),
                process: Box::new(RecordingProcess {
                    actions: self.actions.clone(),
                    terminate_reader: Some(terminate_reader),
                }),
            })
        }
    }

    impl AttachmentBackend for SequencedBlockingBackend {
        fn spawn(&self, _request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
            let index = {
                let mut next_index = self.next_index.lock().map_err(|_| ())?;
                let index = *next_index;
                *next_index += 1;
                index
            };
            let release = self
                .release_spawns
                .lock()
                .map_err(|_| ())?
                .pop_front()
                .ok_or(())?;
            self.spawn_started.send(index).map_err(|_| ())?;
            release.recv().map_err(|_| ())?;
            if self.failures.get(index).copied().unwrap_or(true) {
                return Err(());
            }
            let actions = self.actions.get(index).cloned().ok_or(())?;
            let (terminate_reader, reader) = mpsc::channel();
            Ok(SpawnedAttachment {
                reader: Box::new(UntilTerminatedReader(reader)),
                process: Box::new(RecordingProcess {
                    actions,
                    terminate_reader: Some(terminate_reader),
                }),
            })
        }
    }

    impl AttachmentBackend for FakeBackend {
        fn spawn(&self, request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
            self.spawned
                .lock()
                .expect("spawn record lock")
                .push(request);
            Ok(SpawnedAttachment {
                reader: Box::new(Cursor::new(self.output.clone())),
                process: Box::new(FakeProcess),
            })
        }
    }

    impl AttachmentBackend for FailOnceBackend {
        fn spawn(&self, _request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
            let mut attempts = self.attempts.lock().map_err(|_| ())?;
            *attempts += 1;
            if *attempts == 1 {
                return Err(());
            }
            Ok(SpawnedAttachment {
                reader: Box::new(Cursor::new(Vec::new())),
                process: Box::new(FakeProcess),
            })
        }
    }

    #[test]
    fn attach_streams_bounded_opaque_output_then_closes() {
        let spawned = Arc::new(Mutex::new(Vec::new()));
        let output = vec![b'x'; OUTPUT_CHUNK_BYTES * 2 + 17];
        let manager = AttachmentManager::with_backend(Arc::new(FakeBackend {
            spawned: spawned.clone(),
            output: output.clone(),
        }));
        let (events_tx, events_rx) = mpsc::channel();

        manager
            .attach(
                "attachment-1",
                any_argv(),
                HashMap::new(),
                24,
                80,
                move |event| events_tx.send(event).map_err(|_| ()),
            )
            .expect("attach succeeds");

        assert_eq!(
            spawned.lock().expect("spawn record lock").as_slice(),
            &[AttachmentSpawnRequest {
                attachment_id: "attachment-1".into(),
                argv: any_argv(),
                env: HashMap::new(),
                rows: 24,
                cols: 80,
            }]
        );
        let mut received = Vec::new();
        loop {
            match events_rx
                .recv_timeout(Duration::from_secs(1))
                .expect("attachment event")
            {
                NativeAttachmentEvent::Chunk { bytes } => {
                    assert!(bytes.len() <= OUTPUT_CHUNK_BYTES);
                    received.extend(bytes);
                }
                NativeAttachmentEvent::Closed => break,
                NativeAttachmentEvent::Failed { issue } => {
                    panic!("unexpected attachment failure: {issue:?}")
                }
            }
        }
        assert_eq!(received, output);
    }

    #[test]
    fn attached_client_accepts_input_and_resize_then_detaches_idempotently() {
        let actions = Arc::new(Mutex::new(Vec::new()));
        let manager = AttachmentManager::with_backend(Arc::new(RecordingBackend {
            actions: actions.clone(),
            spawned: Arc::new(Mutex::new(Vec::new())),
        }));

        manager
            .attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
            .expect("attach succeeds");
        manager
            .write("attachment-1", b"hello\r")
            .expect("input succeeds");
        manager
            .resize("attachment-1", 42, 120)
            .expect("resize succeeds");
        manager.detach("attachment-1").expect("detach succeeds");
        manager
            .detach("attachment-1")
            .expect("repeated detach is a no-op");

        manager
            .attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
            .expect("same attachment can reattach after detach");
        manager
            .write("attachment-1", b"again\r")
            .expect("reattached input succeeds");
        manager
            .detach("attachment-1")
            .expect("reattached client detaches");

        assert_eq!(
            actions.lock().expect("process actions lock").as_slice(),
            &[
                ProcessAction::Write(b"hello\r".to_vec()),
                ProcessAction::Resize {
                    rows: 42,
                    cols: 120,
                },
                ProcessAction::Terminate,
                ProcessAction::Write(b"again\r".to_vec()),
                ProcessAction::Terminate,
            ]
        );
    }

    #[test]
    fn a_blocked_attach_does_not_block_other_active_clients() {
        let actions = Arc::new(Mutex::new(Vec::new()));
        let (spawn_started_tx, spawn_started_rx) = mpsc::channel();
        let (release_spawn_tx, release_spawn_rx) = mpsc::channel();
        let manager = Arc::new(AttachmentManager::with_backend(Arc::new(
            BlockingSpawnBackend {
                actions: actions.clone(),
                spawn_started: spawn_started_tx,
                release_spawn: Mutex::new(release_spawn_rx),
            },
        )));
        manager
            .attach(
                "attachment-live",
                any_argv(),
                HashMap::new(),
                24,
                80,
                |_| Ok(()),
            )
            .expect("live attachment starts");

        let blocked_manager = manager.clone();
        let blocked_attach = thread::spawn(move || {
            blocked_manager.attach(
                "attachment-blocked",
                any_argv(),
                HashMap::new(),
                24,
                80,
                |_| Ok(()),
            )
        });
        spawn_started_rx
            .recv_timeout(Duration::from_secs(1))
            .expect("blocked spawn began");

        let writable_manager = manager.clone();
        let (write_result_tx, write_result_rx) = mpsc::channel();
        let writable = thread::spawn(move || {
            let _ =
                write_result_tx.send(writable_manager.write("attachment-live", b"still live\r"));
        });
        let write_result = write_result_rx.recv_timeout(Duration::from_millis(100));

        release_spawn_tx.send(()).expect("release blocked spawn");
        writable.join().expect("write thread ends");
        blocked_attach
            .join()
            .expect("attach thread ends")
            .expect("blocked client starts");
        manager
            .detach("attachment-live")
            .expect("live attachment detaches");
        manager
            .detach("attachment-blocked")
            .expect("blocked attachment detaches");

        assert_eq!(write_result, Ok(Ok(())));
        assert!(matches!(
            actions.lock().expect("process actions lock").as_slice(),
            [ProcessAction::Write(bytes), ProcessAction::Terminate, ProcessAction::Terminate]
                if bytes == b"still live\r"
        ));
    }

    #[test]
    fn a_detached_pending_attach_cannot_consume_a_same_id_reattach_reservation() {
        let first_actions = Arc::new(Mutex::new(Vec::new()));
        let second_actions = Arc::new(Mutex::new(Vec::new()));
        let (spawn_started_tx, spawn_started_rx) = mpsc::channel();
        let (release_first_tx, release_first_rx) = mpsc::channel();
        let (release_second_tx, release_second_rx) = mpsc::channel();
        let manager = Arc::new(AttachmentManager::with_backend(Arc::new(
            SequencedBlockingBackend {
                actions: vec![first_actions.clone(), second_actions.clone()],
                failures: vec![false, false],
                next_index: Mutex::new(0),
                spawn_started: spawn_started_tx,
                release_spawns: Mutex::new(VecDeque::from([release_first_rx, release_second_rx])),
            },
        )));

        let first_manager = manager.clone();
        let first = thread::spawn(move || {
            first_manager.attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
        });
        assert_eq!(spawn_started_rx.recv_timeout(Duration::from_secs(1)), Ok(0));
        manager
            .detach("attachment-1")
            .expect("detach cancels the pending attach");

        let second_manager = manager.clone();
        let second = thread::spawn(move || {
            second_manager.attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
        });
        assert_eq!(spawn_started_rx.recv_timeout(Duration::from_secs(1)), Ok(1));

        release_first_tx.send(()).expect("release first spawn");
        let first_result = first.join().expect("first attach thread ends");
        release_second_tx.send(()).expect("release second spawn");
        let second_result = second.join().expect("second attach thread ends");

        assert_eq!(first_result, Err(attachment_unavailable()));
        assert_eq!(second_result, Ok(()));
        manager
            .write("attachment-1", b"fresh\r")
            .expect("replacement attachment is active");
        manager
            .detach("attachment-1")
            .expect("replacement attachment detaches");
        assert_eq!(
            first_actions
                .lock()
                .expect("first process actions")
                .as_slice(),
            &[ProcessAction::Terminate]
        );
        assert_eq!(
            second_actions
                .lock()
                .expect("second process actions")
                .as_slice(),
            &[
                ProcessAction::Write(b"fresh\r".to_vec()),
                ProcessAction::Terminate,
            ]
        );
    }

    #[test]
    fn a_failed_pending_attach_cannot_clear_a_same_id_reattach_reservation() {
        let first_actions = Arc::new(Mutex::new(Vec::new()));
        let second_actions = Arc::new(Mutex::new(Vec::new()));
        let (spawn_started_tx, spawn_started_rx) = mpsc::channel();
        let (release_first_tx, release_first_rx) = mpsc::channel();
        let (release_second_tx, release_second_rx) = mpsc::channel();
        let manager = Arc::new(AttachmentManager::with_backend(Arc::new(
            SequencedBlockingBackend {
                actions: vec![first_actions, second_actions.clone()],
                failures: vec![true, false],
                next_index: Mutex::new(0),
                spawn_started: spawn_started_tx,
                release_spawns: Mutex::new(VecDeque::from([release_first_rx, release_second_rx])),
            },
        )));

        let first_manager = manager.clone();
        let first = thread::spawn(move || {
            first_manager.attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
        });
        assert_eq!(spawn_started_rx.recv_timeout(Duration::from_secs(1)), Ok(0));
        manager
            .detach("attachment-1")
            .expect("detach cancels the pending attach");

        let second_manager = manager.clone();
        let second = thread::spawn(move || {
            second_manager.attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
        });
        assert_eq!(spawn_started_rx.recv_timeout(Duration::from_secs(1)), Ok(1));

        release_first_tx.send(()).expect("fail first spawn");
        let first_result = first.join().expect("first attach thread ends");
        release_second_tx.send(()).expect("release second spawn");
        let second_result = second.join().expect("second attach thread ends");

        assert_eq!(first_result, Err(attachment_unavailable()));
        assert_eq!(second_result, Ok(()));
        manager
            .write("attachment-1", b"fresh\r")
            .expect("replacement attachment is active");
        manager
            .detach("attachment-1")
            .expect("replacement attachment detaches");
        assert_eq!(
            second_actions
                .lock()
                .expect("second process actions")
                .as_slice(),
            &[
                ProcessAction::Write(b"fresh\r".to_vec()),
                ProcessAction::Terminate,
            ]
        );
    }

    #[test]
    fn invalid_attachment_transport_inputs_fail_with_only_the_safe_issue() {
        let spawned = Arc::new(Mutex::new(Vec::new()));
        let manager = AttachmentManager::with_backend(Arc::new(FakeBackend {
            spawned: spawned.clone(),
            output: Vec::new(),
        }));
        let safe_issue = AttachmentIssue {
            code: "attachment-unavailable",
            message: "The Tend session attachment is unavailable.",
        };

        for (attachment_id, rows, cols) in [
            ("", 24, 80),
            (" attachment-1", 24, 80),
            ("attachment-1 ", 24, 80),
            ("-option", 24, 80),
            ("_leading", 24, 80),
            ("attachment 1", 24, 80),
            ("attachment.1", 24, 80),
            ("attachment/1", 24, 80),
            ("attachmént-1", 24, 80),
            ("attachment\n1", 24, 80),
            ("attachment-1", 0, 80),
            ("attachment-1", 24, 0),
            ("attachment-1", 1_001, 80),
            ("attachment-1", 24, 1_001),
        ] {
            assert_eq!(
                manager.attach(
                    attachment_id,
                    any_argv(),
                    HashMap::new(),
                    rows,
                    cols,
                    |_| Ok(())
                ),
                Err(safe_issue)
            );
        }
        assert_eq!(
            manager.attach(
                &"a".repeat(129),
                any_argv(),
                HashMap::new(),
                24,
                80,
                |_| Ok(())
            ),
            Err(safe_issue)
        );
        assert!(spawned.lock().expect("spawn record lock").is_empty());

        let actions = Arc::new(Mutex::new(Vec::new()));
        let attached = AttachmentManager::with_backend(Arc::new(RecordingBackend {
            actions: actions.clone(),
            spawned: Arc::new(Mutex::new(Vec::new())),
        }));
        attached
            .attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
            .expect("attach succeeds");
        assert_eq!(
            attached.write("attachment-1", &vec![b'x'; 64 * 1024 + 1]),
            Err(safe_issue)
        );
        assert_eq!(
            attached.resize("attachment-1", 0, 80),
            Err(safe_issue)
        );
        assert_eq!(attached.detach("-option"), Err(safe_issue));
        assert!(actions.lock().expect("process actions lock").is_empty());
        attached
            .write("attachment-1", &vec![b'x'; 64 * 1024])
            .expect("input at the bound succeeds");
        assert!(matches!(
            actions.lock().expect("process actions lock").as_slice(),
            [ProcessAction::Write(bytes)] if bytes.len() == 64 * 1024
        ));
        attached
            .detach("attachment-1")
            .expect("valid attachment detaches");
    }

    #[test]
    fn shutdown_terminates_every_distinct_local_client_and_rejects_duplicates() {
        let actions = Arc::new(Mutex::new(Vec::new()));
        let spawned = Arc::new(Mutex::new(Vec::new()));
        let manager = AttachmentManager::with_backend(Arc::new(RecordingBackend {
            actions: actions.clone(),
            spawned: spawned.clone(),
        }));
        let safe_issue = AttachmentIssue {
            code: "attachment-unavailable",
            message: "The Tend session attachment is unavailable.",
        };

        manager
            .attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
            .expect("first attach succeeds");
        assert_eq!(
            manager.attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| Ok(
                ()
            )),
            Err(safe_issue)
        );
        manager
            .attach("attachment-2", any_argv(), HashMap::new(), 40, 120, |_| {
                Ok(())
            })
            .expect("second distinct attach succeeds");

        manager.shutdown();
        manager.shutdown();

        assert_eq!(spawned.lock().expect("spawn record lock").len(), 2);
        assert_eq!(
            actions.lock().expect("process actions lock").as_slice(),
            &[ProcessAction::Terminate, ProcessAction::Terminate]
        );
        assert_eq!(
            manager.write("attachment-1", b"after shutdown"),
            Err(safe_issue)
        );
    }

    #[test]
    fn a_backend_spawn_failure_returns_the_safe_issue_and_allows_retry() {
        let attempts = Arc::new(Mutex::new(0));
        let manager = AttachmentManager::with_backend(Arc::new(FailOnceBackend {
            attempts: attempts.clone(),
        }));

        assert_eq!(
            manager.attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| Ok(
                ()
            )),
            Err(attachment_unavailable())
        );
        manager
            .attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
            .expect("failed spawn releases its attachment reservation");
        assert_eq!(*attempts.lock().expect("attempts lock"), 2);
    }

    #[test]
    fn the_backend_is_asked_to_run_exactly_the_given_argv_and_env() {
        let spawned = Arc::new(Mutex::new(Vec::new()));
        let manager = AttachmentManager::with_backend(Arc::new(FakeBackend {
            spawned: spawned.clone(),
            output: Vec::new(),
        }));
        let argv = vec![
            "ssh".to_owned(),
            "-o".to_owned(),
            "ControlPath=/tmp/tend-master".to_owned(),
            "dev-brian".to_owned(),
        ];
        let env = HashMap::from([("TERM".to_owned(), "xterm-256color".to_owned())]);

        manager
            .attach(
                "attachment-1",
                argv.clone(),
                env.clone(),
                24,
                80,
                |_| Ok(()),
            )
            .expect("attach succeeds");

        assert_eq!(
            spawned.lock().expect("spawn record lock").as_slice(),
            &[AttachmentSpawnRequest {
                attachment_id: "attachment-1".into(),
                argv,
                env,
                rows: 24,
                cols: 80,
            }]
        );
        manager.detach("attachment-1").expect("detach succeeds");
    }

    #[test]
    fn the_pty_command_is_the_argv_with_the_given_env_over_the_inherited_one() {
        let argv: Vec<String> = vec!["tmux".into(), "attach".into(), "-t".into(), "s-1".into()];
        let env = HashMap::from([
            ("TEND_ATTACH_TEST".to_owned(), "given".to_owned()),
            ("PATH".to_owned(), "/tend-test-bin".to_owned()),
        ]);

        let command = super::attachment_command(&argv, &env).expect("argv builds a command");

        assert_eq!(
            command.get_argv(),
            &[
                std::ffi::OsString::from("tmux"),
                std::ffi::OsString::from("attach"),
                std::ffi::OsString::from("-t"),
                std::ffi::OsString::from("s-1"),
            ]
        );
        assert_eq!(
            command.get_env("TEND_ATTACH_TEST"),
            Some(std::ffi::OsStr::new("given"))
        );
        assert_eq!(
            command.get_env("PATH"),
            Some(std::ffi::OsStr::new("/tend-test-bin")),
            "a given entry must win over the inherited one"
        );
        assert!(
            command.get_env("HOME").is_some(),
            "an inherited name the given env does not touch must pass through"
        );
    }

    #[test]
    fn an_argv_that_names_no_program_is_refused_before_anything_spawns() {
        let spawned = Arc::new(Mutex::new(Vec::new()));
        let manager = AttachmentManager::with_backend(Arc::new(FakeBackend {
            spawned: spawned.clone(),
            output: Vec::new(),
        }));

        for argv in [
            Vec::new(),
            vec![String::new()],
            vec![String::new(), "attach".to_owned()],
        ] {
            assert_eq!(
                manager.attach("attachment-1", argv, HashMap::new(), 24, 80, |_| Ok(())),
                Err(attachment_unavailable())
            );
        }
        assert!(spawned.lock().expect("spawn record lock").is_empty());
        manager
            .attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Ok(())
            })
            .expect("a refused argv leaves the attachment free to attach");
    }

    #[test]
    fn attachment_events_have_an_exact_opaque_transport_contract() {
        assert_eq!(
            serde_json::to_value(NativeAttachmentEvent::Chunk {
                bytes: vec![0, 255],
            })
            .expect("serialize chunk"),
            json!({ "kind": "chunk", "bytes": [0, 255] })
        );
        assert_eq!(
            serde_json::to_value(NativeAttachmentEvent::Closed).expect("serialize close"),
            json!({ "kind": "closed" })
        );
        assert_eq!(
            serde_json::to_value(NativeAttachmentEvent::Failed {
                issue: attachment_unavailable(),
            })
            .expect("serialize failure"),
            json!({
                "kind": "failed",
                "issue": {
                    "code": "attachment-unavailable",
                    "message": "The Tend session attachment is unavailable.",
                },
            })
        );
    }

    #[test]
    fn a_closed_webview_channel_terminates_only_its_local_attach_client() {
        let (terminated_tx, terminated_rx) = mpsc::channel();
        let manager = AttachmentManager::with_backend(Arc::new(OutputThenNotifyBackend(
            Mutex::new(Some(terminated_tx)),
        )));

        manager
            .attach("attachment-1", any_argv(), HashMap::new(), 24, 80, |_| {
                Err(())
            })
            .expect("attach starts before the channel closes");

        terminated_rx
            .recv_timeout(Duration::from_secs(1))
            .expect("local attach client terminated");
        manager
            .detach("attachment-1")
            .expect("reader cleanup already detached the client");
    }

    #[test]
    fn reader_failures_report_only_the_fixed_safe_attachment_issue() {
        let manager = AttachmentManager::with_backend(Arc::new(FailingReaderBackend));
        let (events_tx, events_rx) = mpsc::channel();

        manager
            .attach(
                "attachment-1",
                any_argv(),
                HashMap::new(),
                24,
                80,
                move |event| events_tx.send(event).map_err(|_| ()),
            )
            .expect("attach starts");

        assert_eq!(
            events_rx
                .recv_timeout(Duration::from_secs(1))
                .expect("failure event"),
            NativeAttachmentEvent::Failed {
                issue: AttachmentIssue {
                    code: "attachment-unavailable",
                    message: "The Tend session attachment is unavailable.",
                },
            }
        );
    }
}
