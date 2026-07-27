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

use crate::daemon::DAEMON_PATH;

const ATTACHMENT_UNAVAILABLE_MESSAGE: &str = "The Tend session attachment is unavailable.";
const MAX_ATTACHMENT_ID_BYTES: usize = 128;
const MAX_INPUT_BYTES: usize = 64 * 1024;
const MAX_TERMINAL_DIMENSION: u16 = 1_000;
const OUTPUT_CHUNK_BYTES: usize = 8 * 1024;

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentIssue {
    pub code: &'static str,
    pub message: &'static str,
}

impl AttachmentIssue {
    pub(crate) fn unavailable() -> Self {
        Self {
            code: "attachment-unavailable",
            message: ATTACHMENT_UNAVAILABLE_MESSAGE,
        }
    }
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
    /// The home whose Zellij server owns the session: `None` is the local
    /// machine, `Some(host)` a configured remote home reached over ssh.
    host: Option<String>,
    attachment_id: String,
    rows: u16,
    cols: u16,
}

/// Registry key for one attachment client. Scoping the id by home lets equal
/// attachment ids on two homes coexist without colliding.
type AttachmentKey = (Option<String>, String);

fn attachment_key(host: Option<&str>, attachment_id: &str) -> AttachmentKey {
    (host.map(str::to_owned), attachment_id.to_owned())
}

trait AttachmentProcess: Send {
    fn write(&mut self, bytes: &[u8]) -> Result<(), ()>;
    fn resize(&mut self, rows: u16, cols: u16) -> Result<(), ()>;
    fn terminate(&mut self);
}

struct SpawnedAttachment {
    reader: Box<dyn Read + Send>,
    process: Box<dyn AttachmentProcess>,
}

trait AttachmentBackend: Send + Sync {
    fn spawn(&self, request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()>;
}

#[cfg(unix)]
fn effective_user_id() -> u32 {
    unsafe extern "C" {
        fn geteuid() -> u32;
    }

    // SAFETY: `geteuid` takes no arguments, has no failure mode, and returns the
    // effective user ID for the current process.
    unsafe { geteuid() }
}

#[cfg(not(unix))]
fn effective_user_id() -> u32 {
    0
}

fn zellij_attach_command_for_user(
    attachment_id: &str,
    user_id: u32,
) -> portable_pty::CommandBuilder {
    // No `options --mouse-mode` here: in zellij 0.44.3 that flag disables mouse
    // reporting for ANY value, `true` included (verified against a live client).
    // Reporting must stay on — without it xterm.js sees an alternate screen with
    // no scrollback and turns each wheel tick into an Up/Down arrow, which agent
    // TUIs read as prompt history instead of scrolling their transcript.
    let mut command = portable_pty::CommandBuilder::new("zellij");
    command.arg("attach");
    command.arg(attachment_id);
    command.env("PATH", DAEMON_PATH);
    command.env("ZELLIJ_SOCKET_DIR", format!("/tmp/tend-zellij-{user_id}"));
    command
}

fn zellij_borderless_command_for_user(attachment_id: &str, user_id: u32) -> std::process::Command {
    let mut command = std::process::Command::new("zellij");
    command.args([
        "--session",
        attachment_id,
        "action",
        "set-pane-borderless",
        "--pane-id",
        "terminal_0",
        "--borderless",
    ]);
    command.env("PATH", DAEMON_PATH);
    command.env("ZELLIJ_SOCKET_DIR", format!("/tmp/tend-zellij-{user_id}"));
    command
}

fn zellij_list_command_for_user(user_id: u32) -> std::process::Command {
    let mut command = std::process::Command::new("zellij");
    command.args(["list-sessions", "--no-formatting"]);
    command.env("PATH", DAEMON_PATH);
    command.env("ZELLIJ_SOCKET_DIR", format!("/tmp/tend-zellij-{user_id}"));
    command
}

fn zellij_listing_has_active_session(listing: &str, attachment_id: &str) -> bool {
    listing.lines().map(str::trim).any(|line| {
        if line.split_ascii_whitespace().next() != Some(attachment_id) {
            return false;
        }
        let details = line[attachment_id.len()..].trim();
        details
            .strip_prefix("[Created ")
            .and_then(|created| created.strip_suffix(']'))
            .is_some_and(|created| !created.is_empty() && !created.contains(['[', ']']))
    })
}

fn zellij_attach_command_from_listing(
    listing: &str,
    attachment_id: &str,
    user_id: u32,
) -> Result<portable_pty::CommandBuilder, ()> {
    zellij_listing_has_active_session(listing, attachment_id)
        .then(|| zellij_attach_command_for_user(attachment_id, user_id))
        .ok_or(())
}

fn zellij_attach_command_after_borderless_attempt(
    command: portable_pty::CommandBuilder,
    _borderless: Result<(), ()>,
) -> portable_pty::CommandBuilder {
    command
}

fn zellij_attach_command(attachment_id: &str) -> Result<portable_pty::CommandBuilder, ()> {
    let user_id = effective_user_id();
    let output = zellij_list_command_for_user(user_id)
        .output()
        .map_err(|_| ())?;
    if !output.status.success() {
        return Err(());
    }
    let listing = std::str::from_utf8(&output.stdout).map_err(|_| ())?;
    let command = zellij_attach_command_from_listing(listing, attachment_id, user_id)?;
    let borderless = zellij_borderless_command_for_user(attachment_id, user_id)
        .status()
        .map_err(|_| ())
        .and_then(|status| status.success().then_some(()).ok_or(()));
    Ok(zellij_attach_command_after_borderless_attempt(
        command, borderless,
    ))
}

// Remote homes run Zellij natively on the SSH host. The shell reaches them by
// running `ssh` in the local PTY; the remote Zellij flags mirror the local ones
// exactly so a session the daemon created is attachable either way.
//
// The remote `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-$(id -u)` must stay in lockstep
// with the daemon's own socket-dir convention in `src/zellij.ts`
// (`/tmp/tend-zellij-<uid>`): the daemon runs on the same remote machine, so
// `$(id -u)` resolves to the same uid that created the session.
const REMOTE_ZELLIJ_SOCKET_DIR: &str = "/tmp/tend-zellij-$(id -u)";

/// The `sh -lc` script run on the remote host to attach to a session. A login
/// shell is required because Zellij is only on the remote login PATH
/// (`~/.local/bin`), not the non-interactive one.
fn remote_attach_script(attachment_id: &str) -> String {
    format!(
        "ZELLIJ_SOCKET_DIR={REMOTE_ZELLIJ_SOCKET_DIR} exec zellij attach {attachment_id}"
    )
}

fn remote_borderless_script(attachment_id: &str) -> String {
    format!(
        "ZELLIJ_SOCKET_DIR={REMOTE_ZELLIJ_SOCKET_DIR} zellij --session {attachment_id} action set-pane-borderless --pane-id terminal_0 --borderless"
    )
}

fn remote_list_script() -> String {
    format!(
        "ZELLIJ_SOCKET_DIR={REMOTE_ZELLIJ_SOCKET_DIR} zellij list-sessions --no-formatting"
    )
}

/// Argv after `ssh` for a remote attachment command. A PTY attach prepends
/// `-t`; the shared `sh -lc '<script>'` login-shell wrapping (BatchMode base,
/// single-quoted script, `$(id -u)` deferred to the remote shell) is the same
/// one the provisioning pipeline uses, so both quote remote scripts identically.
fn remote_ssh_arguments(host: &str, pty: bool, script: &str) -> Vec<String> {
    let mut arguments = Vec::with_capacity(9);
    if pty {
        arguments.push("-t".into());
    }
    arguments.extend(crate::ssh::login_shell_arguments(host, script));
    arguments
}

/// Refuse to build a remote command for an id that fails the attachment-id
/// charset, so the single-quoted `sh -lc` script can never be broken out of even
/// though `attach` already validates the id before it reaches here.
fn remote_attach_command_for_host(
    host: &str,
    attachment_id: &str,
) -> Result<portable_pty::CommandBuilder, ()> {
    if !is_safe_attachment_id(attachment_id) {
        return Err(());
    }
    let mut command = portable_pty::CommandBuilder::new("ssh");
    for argument in remote_ssh_arguments(host, true, &remote_attach_script(attachment_id)) {
        command.arg(argument);
    }
    command.env("PATH", DAEMON_PATH);
    Ok(command)
}

fn remote_borderless_command_for_host(
    host: &str,
    attachment_id: &str,
) -> Result<std::process::Command, ()> {
    if !is_safe_attachment_id(attachment_id) {
        return Err(());
    }
    let mut command = std::process::Command::new("ssh");
    command.args(remote_ssh_arguments(host, false, &remote_borderless_script(attachment_id)));
    command.env("PATH", DAEMON_PATH);
    Ok(command)
}

fn remote_list_command_for_host(host: &str) -> std::process::Command {
    let mut command = std::process::Command::new("ssh");
    command.args(remote_ssh_arguments(host, false, &remote_list_script()));
    command.env("PATH", DAEMON_PATH);
    command
}

fn remote_attach_command_from_listing(
    listing: &str,
    host: &str,
    attachment_id: &str,
) -> Result<portable_pty::CommandBuilder, ()> {
    if !zellij_listing_has_active_session(listing, attachment_id) {
        return Err(());
    }
    remote_attach_command_for_host(host, attachment_id)
}

/// Mirror of `zellij_attach_command` for a remote home: list sessions over ssh,
/// gate on an active session, run the borderless pre-attach remotely, then build
/// the PTY attach command.
fn remote_zellij_attach_command(
    host: &str,
    attachment_id: &str,
) -> Result<portable_pty::CommandBuilder, ()> {
    let output = remote_list_command_for_host(host).output().map_err(|_| ())?;
    if !output.status.success() {
        return Err(());
    }
    let listing = std::str::from_utf8(&output.stdout).map_err(|_| ())?;
    let command = remote_attach_command_from_listing(listing, host, attachment_id)?;
    let borderless = remote_borderless_command_for_host(host, attachment_id)?
        .status()
        .map_err(|_| ())
        .and_then(|status| status.success().then_some(()).ok_or(()));
    Ok(zellij_attach_command_after_borderless_attempt(
        command, borderless,
    ))
}

#[derive(Debug, Default)]
struct PortablePtyBackend;

impl AttachmentBackend for PortablePtyBackend {
    fn spawn(&self, request: AttachmentSpawnRequest) -> Result<SpawnedAttachment, ()> {
        use portable_pty::PtySize;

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
        let command = match request.host.as_deref() {
            None => zellij_attach_command(&request.attachment_id)?,
            Some(host) => remote_zellij_attach_command(host, &request.attachment_id)?,
        };
        let child = pair.slave.spawn_command(command).map_err(|_| ())?;
        Ok(SpawnedAttachment {
            reader,
            process: Box::new(PortablePtyProcess {
                master: pair.master,
                writer,
                child,
                terminated: false,
            }),
        })
    }
}

struct PortablePtyProcess {
    master: Box<dyn portable_pty::MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
    terminated: bool,
}

impl std::fmt::Debug for PortablePtyProcess {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("PortablePtyProcess")
            .field("terminated", &self.terminated)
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

    fn terminate(&mut self) {
        if !self.terminated {
            self.terminated = true;
            let _ = self.child.kill();
        }
    }
}

impl Drop for PortablePtyProcess {
    fn drop(&mut self) {
        self.terminate();
    }
}

struct ActiveAttachment {
    cancelled: AtomicBool,
    process: Mutex<Box<dyn AttachmentProcess>>,
}

impl ActiveAttachment {
    fn terminate(&self) {
        self.cancelled.store(true, Ordering::Release);
        self.process
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .terminate();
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
        host: Option<&str>,
        attachment_id: &str,
        rows: u16,
        cols: u16,
        mut send: impl FnMut(NativeAttachmentEvent) -> Result<(), ()> + Send + 'static,
    ) -> Result<(), AttachmentIssue> {
        validate_attachment_id(attachment_id)?;
        validate_size(rows, cols)?;
        if self.inner.shutting_down.load(Ordering::Acquire) {
            return Err(AttachmentIssue::unavailable());
        }
        let key = attachment_key(host, attachment_id);
        let request = AttachmentSpawnRequest {
            host: host.map(str::to_owned),
            attachment_id: attachment_id.to_owned(),
            rows,
            cols,
        };
        let mut clients = self
            .inner
            .clients
            .lock()
            .map_err(|_| AttachmentIssue::unavailable())?;
        if self.inner.shutting_down.load(Ordering::Acquire) {
            return Err(AttachmentIssue::unavailable());
        }
        if clients.active.contains_key(&key) || clients.reserving.contains_key(&key) {
            return Err(AttachmentIssue::unavailable());
        }
        let reservation = clients
            .next_reservation
            .checked_add(1)
            .ok_or_else(AttachmentIssue::unavailable)?;
        clients.next_reservation = reservation;
        clients.reserving.insert(key.clone(), reservation);
        drop(clients);

        let spawned = self.inner.backend.spawn(request);
        let spawned = match spawned {
            Ok(spawned) => spawned,
            Err(()) => {
                self.clear_reservation(&key, reservation);
                return Err(AttachmentIssue::unavailable());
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
            .map_err(|_| AttachmentIssue::unavailable())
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
            active.terminate();
            return Err(AttachmentIssue::unavailable());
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
            return Err(AttachmentIssue::unavailable());
        }
        Ok(())
    }

    pub fn write(
        &self,
        host: Option<&str>,
        attachment_id: &str,
        bytes: &[u8],
    ) -> Result<(), AttachmentIssue> {
        validate_attachment_id(attachment_id)?;
        if bytes.is_empty() || bytes.len() > MAX_INPUT_BYTES {
            return Err(AttachmentIssue::unavailable());
        }
        let active = self.active(host, attachment_id)?;
        active
            .process
            .lock()
            .map_err(|_| AttachmentIssue::unavailable())?
            .write(bytes)
            .map_err(|_| AttachmentIssue::unavailable())
    }

    pub fn resize(
        &self,
        host: Option<&str>,
        attachment_id: &str,
        rows: u16,
        cols: u16,
    ) -> Result<(), AttachmentIssue> {
        validate_attachment_id(attachment_id)?;
        validate_size(rows, cols)?;
        let active = self.active(host, attachment_id)?;
        active
            .process
            .lock()
            .map_err(|_| AttachmentIssue::unavailable())?
            .resize(rows, cols)
            .map_err(|_| AttachmentIssue::unavailable())
    }

    pub fn detach(&self, host: Option<&str>, attachment_id: &str) -> Result<(), AttachmentIssue> {
        validate_attachment_id(attachment_id)?;
        let key = attachment_key(host, attachment_id);
        let active = {
            let mut clients = self
                .inner
                .clients
                .lock()
                .map_err(|_| AttachmentIssue::unavailable())?;
            clients.reserving.remove(&key);
            clients.active.remove(&key)
        };
        if let Some(active) = active {
            active.terminate();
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
            let active: Vec<Arc<ActiveAttachment>> =
                clients.active.drain().map(|(_, active)| active).collect();
            clients.reserving.clear();
            active
        };
        for active in active {
            active.terminate();
        }
    }

    fn active(
        &self,
        host: Option<&str>,
        attachment_id: &str,
    ) -> Result<Arc<ActiveAttachment>, AttachmentIssue> {
        self.inner
            .clients
            .lock()
            .map_err(|_| AttachmentIssue::unavailable())?
            .active
            .get(&attachment_key(host, attachment_id))
            .cloned()
            .ok_or_else(AttachmentIssue::unavailable)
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
        Err(AttachmentIssue::unavailable())
    }
}

fn validate_size(rows: u16, cols: u16) -> Result<(), AttachmentIssue> {
    if rows == 0 || cols == 0 || rows > MAX_TERMINAL_DIMENSION || cols > MAX_TERMINAL_DIMENSION {
        Err(AttachmentIssue::unavailable())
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
                let _ = send(NativeAttachmentEvent::Failed {
                    issue: AttachmentIssue::unavailable(),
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
    let Some(inner) = inner.upgrade() else {
        expected.terminate();
        return;
    };
    let mut clients = inner
        .clients
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let removed = clients
        .active
        .get(key)
        .is_some_and(|current| Arc::ptr_eq(current, expected))
        .then(|| clients.active.remove(key))
        .flatten();
    drop(clients);
    if let Some(removed) = removed {
        removed.terminate();
    }
}

#[cfg(test)]
mod tests {
    use std::{
        collections::VecDeque,
        io::{Cursor, Read},
        sync::{Arc, Mutex, mpsc},
        thread,
        time::Duration,
    };

    use serde_json::json;

    use super::{
        ATTACHMENT_UNAVAILABLE_MESSAGE, AttachmentBackend, AttachmentIssue, AttachmentManager,
        AttachmentProcess, AttachmentSpawnRequest, NativeAttachmentEvent, OUTPUT_CHUNK_BYTES,
        SpawnedAttachment, remote_attach_command_for_host, remote_borderless_command_for_host,
        remote_list_command_for_host, zellij_attach_command_after_borderless_attempt,
        zellij_attach_command_for_user, zellij_attach_command_from_listing,
        zellij_borderless_command_for_user, zellij_list_command_for_user,
    };
    use crate::wire_vocabulary;

    /// This sentence runs the other way: Rust owns it, the renderer compares
    /// against it. `ui/src/tauri-client.ts` accepts a `failed` attachment event
    /// only when `issue.message` matches byte for byte, and falls back to
    /// synthesising the same failure when it does not — so a reword here does
    /// not break anything loudly. It just stops the renderer from ever
    /// recognising a real failure event as the one it already knows about.
    #[test]
    fn the_attachment_sentence_matches_the_one_the_renderer_compares_against() {
        for (path, sentence) in wire_vocabulary::renderer_attachment_sentences() {
            assert_eq!(
                sentence, ATTACHMENT_UNAVAILABLE_MESSAGE,
                "{path} spells the attachment failure sentence differently from \
                 ATTACHMENT_UNAVAILABLE_MESSAGE in src-tauri/src/attachment.rs. Rust writes that \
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

        fn terminate(&mut self) {}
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

        fn terminate(&mut self) {
            self.actions
                .lock()
                .expect("process actions lock")
                .push(ProcessAction::Terminate);
            if let Some(terminate_reader) = self.terminate_reader.take() {
                let _ = terminate_reader.send(());
            }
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

        fn terminate(&mut self) {
            if let Some(notify) = self.0.take() {
                let _ = notify.send(());
            }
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
            .attach(None, "attachment-1", 24, 80, move |event| {
                events_tx.send(event).map_err(|_| ())
            })
            .expect("attach succeeds");

        assert_eq!(
            spawned.lock().expect("spawn record lock").as_slice(),
            &[AttachmentSpawnRequest {
                host: None,
                attachment_id: "attachment-1".into(),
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
            .attach(None, "attachment-1", 24, 80, |_| Ok(()))
            .expect("attach succeeds");
        manager
            .write(None, "attachment-1", b"hello\r")
            .expect("input succeeds");
        manager
            .resize(None, "attachment-1", 42, 120)
            .expect("resize succeeds");
        manager.detach(None, "attachment-1").expect("detach succeeds");
        manager
            .detach(None, "attachment-1")
            .expect("repeated detach is a no-op");

        manager
            .attach(None, "attachment-1", 24, 80, |_| Ok(()))
            .expect("same attachment can reattach after detach");
        manager
            .write(None, "attachment-1", b"again\r")
            .expect("reattached input succeeds");
        manager
            .detach(None, "attachment-1")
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
            .attach(None, "attachment-live", 24, 80, |_| Ok(()))
            .expect("live attachment starts");

        let blocked_manager = manager.clone();
        let blocked_attach =
            thread::spawn(move || blocked_manager.attach(None, "attachment-blocked", 24, 80, |_| Ok(())));
        spawn_started_rx
            .recv_timeout(Duration::from_secs(1))
            .expect("blocked spawn began");

        let writable_manager = manager.clone();
        let (write_result_tx, write_result_rx) = mpsc::channel();
        let writable = thread::spawn(move || {
            let _ =
                write_result_tx.send(writable_manager.write(None, "attachment-live", b"still live\r"));
        });
        let write_result = write_result_rx.recv_timeout(Duration::from_millis(100));

        release_spawn_tx.send(()).expect("release blocked spawn");
        writable.join().expect("write thread ends");
        blocked_attach
            .join()
            .expect("attach thread ends")
            .expect("blocked client starts");
        manager
            .detach(None, "attachment-live")
            .expect("live attachment detaches");
        manager
            .detach(None, "attachment-blocked")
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
        let first = thread::spawn(move || first_manager.attach(None, "attachment-1", 24, 80, |_| Ok(())));
        assert_eq!(spawn_started_rx.recv_timeout(Duration::from_secs(1)), Ok(0));
        manager
            .detach(None, "attachment-1")
            .expect("detach cancels the pending attach");

        let second_manager = manager.clone();
        let second =
            thread::spawn(move || second_manager.attach(None, "attachment-1", 24, 80, |_| Ok(())));
        assert_eq!(spawn_started_rx.recv_timeout(Duration::from_secs(1)), Ok(1));

        release_first_tx.send(()).expect("release first spawn");
        let first_result = first.join().expect("first attach thread ends");
        release_second_tx.send(()).expect("release second spawn");
        let second_result = second.join().expect("second attach thread ends");

        assert_eq!(first_result, Err(AttachmentIssue::unavailable()));
        assert_eq!(second_result, Ok(()));
        manager
            .write(None, "attachment-1", b"fresh\r")
            .expect("replacement attachment is active");
        manager
            .detach(None, "attachment-1")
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
        let first = thread::spawn(move || first_manager.attach(None, "attachment-1", 24, 80, |_| Ok(())));
        assert_eq!(spawn_started_rx.recv_timeout(Duration::from_secs(1)), Ok(0));
        manager
            .detach(None, "attachment-1")
            .expect("detach cancels the pending attach");

        let second_manager = manager.clone();
        let second =
            thread::spawn(move || second_manager.attach(None, "attachment-1", 24, 80, |_| Ok(())));
        assert_eq!(spawn_started_rx.recv_timeout(Duration::from_secs(1)), Ok(1));

        release_first_tx.send(()).expect("fail first spawn");
        let first_result = first.join().expect("first attach thread ends");
        release_second_tx.send(()).expect("release second spawn");
        let second_result = second.join().expect("second attach thread ends");

        assert_eq!(first_result, Err(AttachmentIssue::unavailable()));
        assert_eq!(second_result, Ok(()));
        manager
            .write(None, "attachment-1", b"fresh\r")
            .expect("replacement attachment is active");
        manager
            .detach(None, "attachment-1")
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
                manager.attach(None, attachment_id, rows, cols, |_| Ok(())),
                Err(safe_issue.clone())
            );
        }
        assert_eq!(
            manager.attach(None, &"a".repeat(129), 24, 80, |_| Ok(())),
            Err(safe_issue.clone())
        );
        assert!(spawned.lock().expect("spawn record lock").is_empty());

        let actions = Arc::new(Mutex::new(Vec::new()));
        let attached = AttachmentManager::with_backend(Arc::new(RecordingBackend {
            actions: actions.clone(),
            spawned: Arc::new(Mutex::new(Vec::new())),
        }));
        attached
            .attach(None, "attachment-1", 24, 80, |_| Ok(()))
            .expect("attach succeeds");
        assert_eq!(
            attached.write(None, "attachment-1", &vec![b'x'; 64 * 1024 + 1]),
            Err(safe_issue.clone())
        );
        assert_eq!(
            attached.resize(None, "attachment-1", 0, 80),
            Err(safe_issue.clone())
        );
        assert_eq!(attached.detach(None, "-option"), Err(safe_issue));
        assert!(actions.lock().expect("process actions lock").is_empty());
        attached
            .write(None, "attachment-1", &vec![b'x'; 64 * 1024])
            .expect("input at the bound succeeds");
        assert!(matches!(
            actions.lock().expect("process actions lock").as_slice(),
            [ProcessAction::Write(bytes)] if bytes.len() == 64 * 1024
        ));
        attached
            .detach(None, "attachment-1")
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
            .attach(None, "attachment-1", 24, 80, |_| Ok(()))
            .expect("first attach succeeds");
        assert_eq!(
            manager.attach(None, "attachment-1", 24, 80, |_| Ok(())),
            Err(safe_issue.clone())
        );
        manager
            .attach(None, "attachment-2", 40, 120, |_| Ok(()))
            .expect("second distinct attach succeeds");

        manager.shutdown();
        manager.shutdown();

        assert_eq!(spawned.lock().expect("spawn record lock").len(), 2);
        assert_eq!(
            actions.lock().expect("process actions lock").as_slice(),
            &[ProcessAction::Terminate, ProcessAction::Terminate]
        );
        assert_eq!(
            manager.write(None, "attachment-1", b"after shutdown"),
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
            manager.attach(None, "attachment-1", 24, 80, |_| Ok(())),
            Err(AttachmentIssue::unavailable())
        );
        manager
            .attach(None, "attachment-1", 24, 80, |_| Ok(()))
            .expect("failed spawn releases its attachment reservation");
        assert_eq!(*attempts.lock().expect("attempts lock"), 2);
    }

    #[test]
    fn zellij_listing_command_uses_fixed_argv_and_deterministic_environment() {
        let command = zellij_list_command_for_user(501);

        assert_eq!(command.get_program(), std::ffi::OsStr::new("zellij"));
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            [
                std::ffi::OsStr::new("list-sessions"),
                std::ffi::OsStr::new("--no-formatting"),
            ]
        );
        assert_eq!(
            command
                .get_envs()
                .find(|(name, _)| *name == std::ffi::OsStr::new("PATH"))
                .and_then(|(_, value)| value),
            Some(std::ffi::OsStr::new(crate::daemon::DAEMON_PATH))
        );
        assert_eq!(
            command
                .get_envs()
                .find(|(name, _)| *name == std::ffi::OsStr::new("ZELLIJ_SOCKET_DIR"))
                .and_then(|(_, value)| value),
            Some(std::ffi::OsStr::new("/tmp/tend-zellij-501"))
        );
    }

    #[test]
    fn an_exact_active_zellij_listing_builds_the_fixed_attach_command() {
        let command = zellij_attach_command_from_listing(
            "opaque-attachment-id [Created 2m ago]",
            "opaque-attachment-id",
            501,
        )
        .expect("active session builds an attach command");

        assert_eq!(
            command.get_argv(),
            &[
                std::ffi::OsString::from("zellij"),
                std::ffi::OsString::from("attach"),
                std::ffi::OsString::from("opaque-attachment-id"),
            ]
        );
        assert_eq!(
            command.get_env("PATH"),
            Some(std::ffi::OsStr::new(crate::daemon::DAEMON_PATH))
        );
        assert_eq!(
            command.get_env("ZELLIJ_SOCKET_DIR"),
            Some(std::ffi::OsStr::new("/tmp/tend-zellij-501"))
        );
    }

    #[test]
    fn the_initial_tend_pane_is_made_borderless_before_attach() {
        let command = zellij_borderless_command_for_user("opaque-attachment-id", 501);

        assert_eq!(command.get_program(), std::ffi::OsStr::new("zellij"));
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            [
                std::ffi::OsStr::new("--session"),
                std::ffi::OsStr::new("opaque-attachment-id"),
                std::ffi::OsStr::new("action"),
                std::ffi::OsStr::new("set-pane-borderless"),
                std::ffi::OsStr::new("--pane-id"),
                std::ffi::OsStr::new("terminal_0"),
                std::ffi::OsStr::new("--borderless"),
            ]
        );
        assert_eq!(
            command
                .get_envs()
                .find(|(name, _)| *name == std::ffi::OsStr::new("PATH"))
                .and_then(|(_, value)| value),
            Some(std::ffi::OsStr::new(crate::daemon::DAEMON_PATH))
        );
        assert_eq!(
            command
                .get_envs()
                .find(|(name, _)| *name == std::ffi::OsStr::new("ZELLIJ_SOCKET_DIR"))
                .and_then(|(_, value)| value),
            Some(std::ffi::OsStr::new("/tmp/tend-zellij-501"))
        );
    }

    #[test]
    fn borderless_failure_does_not_suppress_a_valid_attach_command() {
        let command = zellij_attach_command_after_borderless_attempt(
            zellij_attach_command_for_user("opaque-attachment-id", 501),
            Err(()),
        );

        assert_eq!(
            command.get_argv(),
            &[
                std::ffi::OsString::from("zellij"),
                std::ffi::OsString::from("attach"),
                std::ffi::OsString::from("opaque-attachment-id"),
            ]
        );
    }

    #[test]
    fn absent_exited_unknown_and_malformed_listings_do_not_build_an_attach_command() {
        for listing in [
            "",
            "tend-zellij-1-review [Created 3m ago]",
            "tend-zellij-1 [Created 2m ago] (EXITED - attach to resurrect)",
            "tend-zellij-1 [Created 2m ago] (EXITED: attach to restore)",
            "tend-zellij-1 [Created 2m ago] (UNKNOWN)",
            "tend-zellij-1 Created 2m ago",
        ] {
            assert!(zellij_attach_command_from_listing(listing, "tend-zellij-1", 501).is_err());
        }
    }

    #[test]
    fn a_remote_attach_runs_zellij_over_ssh_in_a_login_shell_pty() {
        let command = remote_attach_command_for_host("devbox", "opaque-attachment-id")
            .expect("a safe id builds a remote attach command");

        assert_eq!(
            command.get_argv(),
            &[
                std::ffi::OsString::from("ssh"),
                std::ffi::OsString::from("-t"),
                std::ffi::OsString::from("-o"),
                std::ffi::OsString::from("BatchMode=yes"),
                std::ffi::OsString::from("devbox"),
                std::ffi::OsString::from("--"),
                std::ffi::OsString::from("sh"),
                std::ffi::OsString::from("-lc"),
                std::ffi::OsString::from(
                    "'ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-$(id -u) exec zellij attach opaque-attachment-id'"
                ),
            ]
        );
        assert_eq!(
            command.get_env("PATH"),
            Some(std::ffi::OsStr::new(crate::daemon::DAEMON_PATH))
        );
    }

    #[test]
    fn a_remote_listing_runs_zellij_over_ssh_without_a_pty() {
        let command = remote_list_command_for_host("devbox");

        assert_eq!(command.get_program(), std::ffi::OsStr::new("ssh"));
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            [
                std::ffi::OsStr::new("-o"),
                std::ffi::OsStr::new("BatchMode=yes"),
                std::ffi::OsStr::new("devbox"),
                std::ffi::OsStr::new("--"),
                std::ffi::OsStr::new("sh"),
                std::ffi::OsStr::new("-lc"),
                std::ffi::OsStr::new(
                    "'ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-$(id -u) zellij list-sessions --no-formatting'"
                ),
            ]
        );
        assert_eq!(
            command
                .get_envs()
                .find(|(name, _)| *name == std::ffi::OsStr::new("PATH"))
                .and_then(|(_, value)| value),
            Some(std::ffi::OsStr::new(crate::daemon::DAEMON_PATH))
        );
    }

    #[test]
    fn a_remote_borderless_pre_attach_runs_over_ssh_without_a_pty() {
        let command = remote_borderless_command_for_host("devbox", "opaque-attachment-id")
            .expect("a safe id builds a remote borderless command");

        assert_eq!(command.get_program(), std::ffi::OsStr::new("ssh"));
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            [
                std::ffi::OsStr::new("-o"),
                std::ffi::OsStr::new("BatchMode=yes"),
                std::ffi::OsStr::new("devbox"),
                std::ffi::OsStr::new("--"),
                std::ffi::OsStr::new("sh"),
                std::ffi::OsStr::new("-lc"),
                std::ffi::OsStr::new(
                    "'ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-$(id -u) zellij --session opaque-attachment-id action set-pane-borderless --pane-id terminal_0 --borderless'"
                ),
            ]
        );
    }

    #[test]
    fn a_remote_command_refuses_to_quote_an_unsafe_attachment_id() {
        for unsafe_id in [
            "", " opaque", "opaque ", "-leading", "_leading", "opaque id", "opaque.id",
            "opaque/id", "opaque'id", "opaque;id", "opaqué", &"a".repeat(129),
        ] {
            assert!(
                remote_attach_command_for_host("devbox", unsafe_id).is_err(),
                "attach accepted {unsafe_id:?}"
            );
            assert!(
                remote_borderless_command_for_host("devbox", unsafe_id).is_err(),
                "borderless accepted {unsafe_id:?}"
            );
        }
        assert!(remote_attach_command_for_host("devbox", "opaque-attachment_1").is_ok());
    }

    #[test]
    fn equal_attachment_ids_on_two_homes_do_not_collide() {
        let spawned = Arc::new(Mutex::new(Vec::new()));
        let manager = AttachmentManager::with_backend(Arc::new(RecordingBackend {
            actions: Arc::new(Mutex::new(Vec::new())),
            spawned: spawned.clone(),
        }));

        manager
            .attach(None, "attachment-1", 24, 80, |_| Ok(()))
            .expect("local attach succeeds");
        manager
            .attach(Some("devbox"), "attachment-1", 24, 80, |_| Ok(()))
            .expect("a same-id attach on a remote home does not collide");

        assert_eq!(
            spawned
                .lock()
                .expect("spawn record lock")
                .iter()
                .map(|request| request.host.clone())
                .collect::<Vec<_>>(),
            vec![None, Some("devbox".to_owned())]
        );

        // Each scope has its own lifecycle: detaching one leaves the other live.
        manager
            .detach(None, "attachment-1")
            .expect("local detaches");
        manager
            .write(Some("devbox"), "attachment-1", b"still\r")
            .expect("the remote-scoped client is still active after the local detach");
        manager
            .write(None, "attachment-1", b"gone\r")
            .expect_err("the detached local client no longer accepts input");
        manager
            .detach(Some("devbox"), "attachment-1")
            .expect("remote detaches");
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
                issue: AttachmentIssue::unavailable(),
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
            .attach(None, "attachment-1", 24, 80, |_| Err(()))
            .expect("attach starts before the channel closes");

        terminated_rx
            .recv_timeout(Duration::from_secs(1))
            .expect("local attach client terminated");
        manager
            .detach(None, "attachment-1")
            .expect("reader cleanup already detached the client");
    }

    #[test]
    fn reader_failures_report_only_the_fixed_safe_attachment_issue() {
        let manager = AttachmentManager::with_backend(Arc::new(FailingReaderBackend));
        let (events_tx, events_rx) = mpsc::channel();

        manager
            .attach(None, "attachment-1", 24, 80, move |event| {
                events_tx.send(event).map_err(|_| ())
            })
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
