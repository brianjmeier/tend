//! The ssh-over-IAP adapter of `Pipe`. Every channel is its own `ssh` connection (no shared master),
//! so bulk never queues in front of control, and so is every script, which `/bin/sh -s` runs there
//! from ssh's input. The far end announces itself with a ready line before the link's bytes flow; an
//! `ssh` that ends first, or one that ends a script with ssh's own exit, is read here, once, into a
//! `LinkFault`, so gcloud's sign-in text never travels further than this crate. On the machine
//! reached, `ends` takes each lane's connection from `hand_over`, the far end's command, as C7's
//! `FarEnds`.

use std::collections::BTreeMap;
use std::io;
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use tend_link::{BoxFuture, Bytes, Channel, FarEnds, Lane, LinkFault, MachineId, Outgoing, Output, Pipe, World};
use tend_world::{Exit, Instant};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::{UnixListener, UnixStream};
use tokio::process::{Child, Command};
use tokio::sync::mpsc;

/// Every `ssh` this adapter runs: its own connection, and ssh's own checks that it still lives.
const OPTIONS: [&str; 13] = [
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ControlMaster=no",
    "-o",
    "ControlPath=none",
    "-o",
    "ServerAliveInterval=5",
    "-o",
    "ServerAliveCountMax=4",
    "-o",
    "ConnectTimeout=30",
];
/// ssh's own exit, when its connection failed or dropped; a script's own 255 reads the same.
const SSH_LOST: i32 = 255;
/// How long an open waits for the far end's ready line.
pub const CONNECT: Duration = Duration::from_secs(60);
/// The line the far end sends before anything else.
pub const READY: &[u8] = b"tend-ready\n";
const STDERR_KEPT: u64 = 16 * 1024;
/// How long a connection at `ends` has to name its lane.
pub const NAME_WAIT: Duration = Duration::from_secs(5);
/// How long `ends` waits after a failed accept before the next.
const ACCEPT_PAUSE: Duration = Duration::from_millis(100);
/// The longest lane name and its newline.
const NAME_MOST: usize = "control\n".len();
/// D10's check of the credential a lane sends.
type Proves = dyn Fn(&[u8]) -> bool + Send + Sync;
/// The longest link credential a lane carries.
pub const CREDENTIAL_MOST: usize = 256;

#[derive(Clone, PartialEq, Eq)]
pub struct SshConfig {
    /// The `ssh` program.
    pub ssh: PathBuf,
    /// Each machine's ssh host alias.
    pub hosts: BTreeMap<MachineId, String>,
    /// The far end's command; the lane's name is its last argument.
    pub remote: Vec<String>,
    /// The link's credential (D10's), sent as the first line on every lane once the far end is
    /// ready; one line of at most `CREDENTIAL_MOST` bytes.
    pub credential: String,
}

impl std::fmt::Debug for SshConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SshConfig").field("ssh", &self.ssh).field("hosts", &self.hosts).field("remote", &self.remote).finish_non_exhaustive()
    }
}

pub fn pipe(w: World, cfg: SshConfig) -> impl Pipe {
    SshPipe { w, cfg }
}

struct SshPipe {
    w: World,
    cfg: SshConfig,
}

fn lane_name(lane: Lane) -> &'static str {
    match lane {
        Lane::Control => "control",
        Lane::Streams => "streams",
        Lane::Bulk => "bulk",
    }
}

fn lane_named(name: &str) -> Option<Lane> {
    [Lane::Control, Lane::Streams, Lane::Bulk].into_iter().find(|lane| lane_name(*lane) == name)
}

fn shell_word(word: &str) -> String {
    format!("'{}'", word.replace('\'', r#"'"'"'"#))
}

fn valid_alias(alias: &str) -> bool {
    alias.len() <= 255
        && alias.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && alias.chars().all(|c| c.is_ascii_alphanumeric() || "._@+-".contains(c))
}

const SIGN_IN: &[&str] = &[
    "There was a problem refreshing your current auth tokens: ",
    "There was a problem refreshing auth tokens for account ",
    "There was a problem reauthenticating while refreshing your current auth tokens: ",
    "You do not currently have an active account selected.",
    "Please run:",
];

/// What an `ssh` that failed on its own said, before the far end was ready or as its own exit, as a
/// fault.
pub fn fault_of(stderr: &str) -> LinkFault {
    let signed_out = stderr.lines().any(|line| {
        line.strip_prefix("ERROR: (gcloud.").and_then(|rest| rest.split_once(") ")).is_some_and(|(_, said)| {
            SIGN_IN.iter().any(|phrase| said.starts_with(phrase)) && (!said.starts_with("Please run:") || stderr.contains("gcloud auth login"))
        })
    });
    if signed_out { LinkFault::SignedOut } else { LinkFault::Unreachable }
}

impl SshPipe {
    fn command(&self, alias: &str, lane: Lane) -> Command {
        let remote: Vec<String> = ["/bin/sh", "-c", "printf 'tend-ready\\n'; exec \"$@\"", "tend-lane"]
            .into_iter()
            .map(str::to_owned)
            .chain(self.cfg.remote.iter().cloned())
            .chain([lane_name(lane).to_owned()])
            .map(|word| shell_word(&word))
            .collect();
        let mut cmd = Command::new(&self.cfg.ssh);
        cmd.args(OPTIONS).args(["--", alias, &remote.join(" ")]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
        cmd
    }

    fn alias(&self, m: &MachineId) -> Result<&str, LinkFault> {
        self.cfg.hosts.get(m).map(String::as_str).filter(|alias| valid_alias(alias)).ok_or_else(|| LinkFault::Refused(format!("{m} has no ssh host")))
    }

    async fn run_script(&self, m: &MachineId, script: Bytes) -> Result<Output, LinkFault> {
        let mut cmd = tend_world::Command::new(&self.cfg.ssh, "/").args(OPTIONS).args(["--", self.alias(m)?, "/bin/sh -s"]);
        cmd.env = self.w.env.vars().into_iter().collect();
        cmd.stdin = script;
        let output = self.w.processes.run(cmd).await;
        match &output.exit {
            Exit::Code(SSH_LOST) => Err(fault_of(&String::from_utf8_lossy(&output.stderr))),
            Exit::Code(_) => Ok(output),
            Exit::Signal(_) => Err(LinkFault::Unreachable),
            Exit::NotStarted(why) => Err(LinkFault::Refused(format!("ssh could not start: {why}"))),
        }
    }

    async fn dial(&self, m: &MachineId, lane: Lane) -> Result<Channel, LinkFault> {
        let alias = self.alias(m)?;
        let credential = &self.cfg.credential;
        if credential.is_empty() || credential.len() > CREDENTIAL_MOST || credential.contains('\n') {
            return Err(LinkFault::Refused("the link's credential is not one line a lane carries".into()));
        }
        let mut child = self.command(alias, lane).spawn().map_err(|error| LinkFault::Refused(format!("ssh could not start: {error}")))?;
        let (Some(mut stdout), Some(stdin), Some(mut stderr)) = (child.stdout.take(), child.stdin.take(), child.stderr.take()) else {
            return Err(LinkFault::Refused("ssh started without its pipes".into()));
        };
        let mut heard = Vec::new();
        let ready = async {
            let mut byte = [0u8; 1];
            while heard.len() < READY.len() {
                // An end before the ready line is ssh ending: its stderr says why.
                (stdout.read(&mut byte).await.ok()? == 1).then_some(())?;
                heard.push(byte[0]);
            }
            Some(heard == READY)
        };
        tokio::select! {
            ready = ready => match ready {
                Some(true) => {}
                Some(false) => return Err(LinkFault::Refused("the far end did not answer as Tend".into())),
                None => return Err(fault_of(&said(&mut child, &mut stderr).await)),
            },
            _ = child.wait() => return Err(fault_of(&said(&mut child, &mut stderr).await)),
            () = self.w.timers.sleep_until(self.w.clock.now() + CONNECT) => return Err(LinkFault::Unreachable),
        }
        // ssh's own words after the start are nobody's; a full stderr pipe would stall it.
        tokio::spawn(async move { tokio::io::copy(&mut stderr, &mut tokio::io::sink()).await });
        let mut outgoing = Writes(stdin);
        outgoing.send(Bytes::from(format!("{credential}\n"))).await?;
        Ok(Channel { incoming: chunks(stdout, child), outgoing: Box::new(outgoing) })
    }
}

/// What `from` reads, chunk by chunk, until it ends; `held` lives as long as the stream.
fn chunks<H: Send + 'static>(from: impl AsyncRead + Send + Unpin + 'static, held: H) -> BoxStream<'static, Bytes> {
    futures::stream::unfold((from, held), |(mut from, held)| async move {
        let mut chunk = vec![0u8; 64 * 1024];
        match from.read(&mut chunk).await {
            Ok(0) | Err(_) => None,
            Ok(n) => {
                chunk.truncate(n);
                Some((Bytes::from(chunk), (from, held)))
            }
        }
    })
    .boxed()
}

async fn said(child: &mut Child, stderr: &mut (impl AsyncRead + Unpin)) -> String {
    let mut words = Vec::new();
    // What ssh said is best effort: a broken stderr reads as nothing said.
    let _ = stderr.take(STDERR_KEPT).read_to_end(&mut words).await;
    let _ = child.start_kill();
    String::from_utf8_lossy(&words).into_owned()
}

impl Pipe for SshPipe {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>> {
        let m = m.clone();
        async move { self.dial(&m, lane).await }.boxed()
    }

    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>> {
        let m = m.clone();
        async move { self.run_script(&m, script).await }.boxed()
    }
}

struct Writes<W>(W);

impl<W: AsyncWrite + Send + Unpin> Outgoing for Writes<W> {
    fn send(&mut self, bytes: Bytes) -> BoxFuture<'_, Result<(), LinkFault>> {
        async move {
            self.0.write_all(&bytes).await.map_err(|_| LinkFault::Unreachable)?;
            self.0.flush().await.map_err(|_| LinkFault::Unreachable)
        }
        .boxed()
    }
}

/// The daemon's side on the machine reached: every connection `hand_over` makes at `at` arrives as
/// a channel with its lane, once the link's credential it sends next is one `proves` (D10's check)
/// accepts. The socket is the owner's alone, in a folder that is the daemon's user's alone; a
/// connection from another user, or one that does not name a lane and prove the credential within
/// `NAME_WAIT`, is dropped. A socket left at `at` by an earlier daemon is replaced; any other file
/// there is not.
///
/// # Errors
/// When `at`'s folder is not this user's alone, or nothing can listen at `at`.
pub fn ends(w: World, at: &Path, proves: impl Fn(&[u8]) -> bool + Send + Sync + 'static) -> io::Result<FarEnds> {
    let proves: Arc<Proves> = Arc::new(proves);
    use std::os::unix::fs::FileTypeExt;
    let own = std::fs::metadata(at.parent().unwrap_or(Path::new(".")))
        .ok()
        .filter(|folder| folder.mode() & 0o077 == 0)
        .map(|folder| folder.uid())
        .ok_or_else(|| io::Error::new(io::ErrorKind::PermissionDenied, format!("{} is not in a folder only its owner reaches", at.display())))?;
    if std::fs::symlink_metadata(at).is_ok_and(|meta| meta.file_type().is_socket()) {
        std::fs::remove_file(at)?;
    }
    let listener = UnixListener::bind(at)?;
    std::fs::set_permissions(at, std::fs::Permissions::from_mode(0o600))?;
    let (named_ends, arrived) = mpsc::channel(16);
    tokio::spawn(async move {
        loop {
            let stream = tokio::select! {
                accepted = listener.accept() => accepted.map(|(stream, _)| stream),
                () = named_ends.closed() => break,
            };
            // A failed accept is that one connection's; the next is still taken, after a pause so a
            // lasting failure (out of descriptors) does not spin.
            let Ok(stream) = stream else {
                w.timers.sleep_until(w.clock.now() + ACCEPT_PAUSE).await;
                continue;
            };
            let deadline = w.clock.now() + NAME_WAIT;
            let (w, named_ends, proves) = (w.clone(), named_ends.clone(), proves.clone());
            tokio::spawn(async move {
                if let Some(end) = named(&w, stream, own, deadline, &*proves).await {
                    // Nobody takes it once `FarEnds` is dropped; the connection goes with it.
                    let _ = named_ends.send(end).await;
                }
            });
        }
    });
    Ok(futures::stream::unfold(arrived, |mut arrived| async move { Some((arrived.recv().await?, arrived)) }).boxed())
}

/// The lane `stream` names, when its peer is `own` user and by `deadline` it names one and sends a
/// credential `proves` accepts.
async fn named(w: &World, stream: UnixStream, own: u32, deadline: Instant, proves: &Proves) -> Option<(Lane, Channel)> {
    if stream.peer_cred().ok()?.uid() != own {
        return None;
    }
    let (mut read, write) = stream.into_split();
    let reading = async {
        let lane = lane_named(std::str::from_utf8(&line(&mut read, NAME_MOST).await?).ok()?)?;
        proves(&line(&mut read, CREDENTIAL_MOST + 1).await?).then_some(lane)
    };
    let lane = tokio::select! {
        lane = reading => lane?,
        () = w.timers.sleep_until(deadline) => return None,
    };
    Some((lane, Channel { incoming: chunks(read, ()), outgoing: Box::new(Writes(write)) }))
}

/// The next line `from` sends, without its newline, when it ends within `most` bytes.
async fn line(from: &mut (impl AsyncRead + Unpin), most: usize) -> Option<Vec<u8>> {
    let mut said = Vec::with_capacity(most);
    let mut byte = [0u8; 1];
    while said.len() < most {
        (from.read(&mut byte).await.ok()? == 1).then_some(())?;
        if byte[0] == b'\n' {
            return Some(said);
        }
        said.push(byte[0]);
    }
    None
}

/// The far end's command for one lane: connects to the daemon's `ends` at `at`, names `lane`, then
/// carries `from` (first the link's credential the near end sent, then the lane's bytes) to the
/// daemon and the daemon's bytes to `to`. It ends when the daemon lets go; `from`
/// ending first leaves the daemon's answers flowing until then.
///
/// # Errors
/// When the daemon is not listening at `at`, or the connection drops.
pub async fn hand_over(at: &Path, lane: Lane, mut from: impl AsyncRead + Unpin, mut to: impl AsyncWrite + Unpin) -> std::io::Result<()> {
    let (mut read, mut write) = UnixStream::connect(at).await?.into_split();
    write.write_all(format!("{}\n", lane_name(lane)).as_bytes()).await?;
    let up = async {
        tokio::io::copy(&mut from, &mut write).await?;
        write.shutdown().await
    };
    let down = async {
        tokio::io::copy(&mut read, &mut to).await?;
        to.flush().await
    };
    tokio::pin!(up, down);
    tokio::select! {
        sent = &mut up => {
            sent?;
            down.await
        }
        heard = &mut down => heard,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // traces: P7 keep "every accepted connection whose peer is not the daemon's own user is dropped"
    #[tokio::test]
    async fn a_connection_whose_peer_is_another_user_is_dropped() {
        let w = tend_world::FakeWorld::new();
        let (ours, mut client) = UnixStream::pair().unwrap();
        let theirs = ours.peer_cred().unwrap().uid() + 1;
        client.write_all(b"control\nproof\n").await.unwrap();

        let (stranger, mut other) = UnixStream::pair().unwrap();
        other.write_all(b"control\nproof\n").await.unwrap();
        let own = stranger.peer_cred().unwrap().uid();

        assert!(named(&w.world, ours, theirs, w.world.clock.now() + NAME_WAIT, &|_: &[u8]| true).await.is_none());
        assert!(named(&w.world, stranger, own, w.world.clock.now() + NAME_WAIT, &|_: &[u8]| true).await.is_some());
    }
}
