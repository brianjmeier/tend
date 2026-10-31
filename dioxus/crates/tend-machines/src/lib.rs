//! One-shot machine work: the remote user service under the Rust app's own name and data folder,
//! the build it runs, the files it holds, the memory floor on this machine, and the `Links` every
//! reader of another machine finds its link in. Each piece of remote work is one ssh run, answered
//! once: a reply lost on the way back says the work may have run and is never sent again by itself
//! (a press runs it again, and every script is safe to run twice).

mod memory;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use tend_link::{Link, Pipe};
use tend_wire::next::{Answer, Done, Refusal, RefusalKind};
use tend_wire::stream::BuildId;
use tend_world::{Bytes, Command, Exit, Install, MachineId, World};
use tokio::sync::watch;

pub use memory::{ADMITTED_SETTLE, Admission, HEAD_PATIENCE, MemoryAsk, MemoryReading, StartedBy, derived_floor};

/// ssh's own exit when the connection failed or dropped, before or after the far command ran.
const SSH_LOST: i32 = 255;

/// One file a machine holds for the person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MachineFile {
    pub name: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MachineFiles {
    Held(Vec<MachineFile>),
    Refused(Refusal),
}

/// How this daemon reaches other machines: the `ssh` it runs and the variables it runs it with.
pub struct Ssh {
    pub program: PathBuf,
    pub env: Vec<(String, String)>,
}

pub struct Machines {
    w: World,
    install: Install,
    ssh: Ssh,
    links: watch::Sender<BTreeMap<MachineId, Arc<Link>>>,
    hosts: Mutex<BTreeMap<MachineId, String>>,
    memory: watch::Receiver<Option<MemoryReading>>,
    line: Mutex<memory::Line>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn refused(kind: RefusalKind, why: String) -> Refusal {
    Refusal { kind, why }
}

/// Whether a remote run did its work, else why not, in the machine's words.
fn outcome(m: &MachineId, what: &str, exit: &Exit, stderr: &[u8]) -> Result<(), Refusal> {
    let said = String::from_utf8_lossy(stderr).trim().to_owned();
    match exit {
        Exit::Code(0) => Ok(()),
        Exit::Code(SSH_LOST) => Err(refused(
            RefusalKind::Unreachable,
            format!("the connection to {m} dropped before it answered, so {what} may have run; ask again to finish it ({said})"),
        )),
        Exit::NotStarted(why) => Err(refused(RefusalKind::Unreachable, format!("ssh could not start, so {what} did not reach {m}: {why}"))),
        Exit::Code(_) | Exit::Signal(_) => Err(refused(RefusalKind::Invalid, format!("{m} refused {what}: {said}"))),
    }
}

impl Machines {
    /// `links` is the sender of the `Links` every reader gets; `memory` this machine's last reading,
    /// none while it cannot be read (then no start waits for memory).
    pub fn new(
        w: World,
        install: Install,
        ssh: Ssh,
        links: watch::Sender<BTreeMap<MachineId, Arc<Link>>>,
        memory: watch::Receiver<Option<MemoryReading>>,
    ) -> Machines {
        Machines { w, install, ssh, links, hosts: Mutex::new(BTreeMap::new()), memory, line: Mutex::default() }
    }

    /// Starts `m`'s link over `pipe` and names its ssh `host`; a machine already linked keeps its one
    /// link and takes the new host.
    pub fn add(&self, m: MachineId, host: String, pipe: Arc<dyn Pipe>) {
        lock(&self.hosts).insert(m.clone(), host);
        self.links.send_if_modified(|links| {
            let fresh = !links.contains_key(&m);
            if fresh {
                links.insert(m.clone(), Arc::new(Link::start(m, pipe, self.w.clone())));
            }
            fresh
        });
    }

    /// Drops `m`'s link; it ends once the last reader lets its `Arc` go.
    pub fn remove(&self, m: &MachineId) {
        lock(&self.hosts).remove(m);
        self.links.send_if_modified(|links| links.remove(m).is_some());
    }

    /// Writes the remote user service under the Rust app's name and starts it on the build `m` has
    /// staged.
    pub async fn provision(&self, m: &MachineId) -> Answer {
        let unit = self.unit();
        let script = format!(
            "{data}\nunits=\"${{XDG_CONFIG_HOME:-$HOME/.config}}/systemd/user\"\nmkdir -p \"$data\" \"$units\"\n\
             [ -x \"$data/current/tend-daemon\" ] || {{ echo \"no build is staged in $data/current\" >&2; exit 3; }}\n\
             cat > \"$units/{unit}.new\" <<'UNIT'\n{service}UNIT\nmv \"$units/{unit}.new\" \"$units/{unit}\"\n\
             systemctl --user daemon-reload\nsystemctl --user enable --now {unit}\n",
            data = self.data_line(),
            service = self.service(),
        );
        match self.run(m, "provisioning", script).await {
            Ok(_) => Answer::Done(Done::new("provisioned", m.as_str()).with("service", unit)),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// Points `m`'s service at the staged build `to` and restarts it.
    pub async fn update(&self, m: &MachineId, to: BuildId) -> Answer {
        let unit = self.unit();
        let script = format!(
            "{data}\n[ -x \"$data/builds/{to}/tend-daemon\" ] || {{ echo \"build {to} is not staged in $data/builds\" >&2; exit 3; }}\n\
             ln -sfn \"builds/{to}\" \"$data/current\"\nsystemctl --user restart {unit}\n",
            data = self.data_line(),
            to = to.as_str(),
        );
        match self.run(m, "the update", script).await {
            Ok(_) => Answer::Done(Done::new("updated", m.as_str()).with("build", to.as_str())),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// The files `m` holds for the person, in its data folder's `files`.
    pub async fn files(&self, m: &MachineId) -> MachineFiles {
        let script = format!(
            "{data}\n[ -d \"$data/files\" ] || exit 0\ncd \"$data/files\"\n\
             for f in *; do [ -f \"$f\" ] && printf '%s\\t%s\\0' \"$(wc -c < \"$f\" | tr -d ' ')\" \"$f\"; done; exit 0\n",
            data = self.data_line(),
        );
        match self.run(m, "listing its files", script).await {
            Ok(listed) => MachineFiles::Held(
                listed
                    .split(|byte| *byte == 0)
                    .filter_map(|entry| {
                        let (bytes, name) = std::str::from_utf8(entry).ok()?.split_once('\t')?;
                        Some(MachineFile { name: name.to_owned(), bytes: bytes.parse().ok()? })
                    })
                    .collect(),
            ),
            Err(refusal) => MachineFiles::Refused(refusal),
        }
    }

    /// Whether a start may go ahead on this machine now; ask again while it waits.
    pub fn admit(&self, ask: MemoryAsk) -> Admission {
        let reading = *self.memory.borrow();
        lock(&self.line).admit(ask, reading, self.w.clock.now())
    }

    /// Takes a start that no longer wants to run out of the line.
    pub fn withdraw(&self, owner: &str, key: &str) {
        lock(&self.line).withdraw(owner, key);
    }

    /// The person's floor, or none for a quarter of the machine's memory.
    pub fn set_floor(&self, bytes: Option<u64>) {
        lock(&self.line).floor = bytes;
    }

    fn unit(&self) -> String {
        format!("{}.service", self.install.launchd_label)
    }

    fn data_line(&self) -> String {
        format!("set -eu\ndata=\"$HOME/.local/share/{}\"", self.install.bundle_id.as_str())
    }

    fn service(&self) -> String {
        let data = format!("%h/.local/share/{}", self.install.bundle_id.as_str());
        format!(
            "[Unit]\nDescription=Tend daemon ({bundle})\n\n[Service]\nExecStart={data}/current/tend-daemon --under {data}\nRestart=on-failure\n\n\
             [Install]\nWantedBy=default.target\n",
            bundle = self.install.bundle_id.as_str(),
        )
    }

    /// Runs `script` once on `m` through ssh and hands back what it printed.
    async fn run(&self, m: &MachineId, what: &str, script: String) -> Result<Bytes, Refusal> {
        let host = lock(&self.hosts).get(m).cloned();
        let Some(host) = host else {
            let closest = lock(&self.hosts).keys().map(ToString::to_string).collect();
            return Err(refused(RefusalKind::Unknown { closest }, format!("Tend knows no machine {m}")));
        };
        let mut cmd = Command::new(&self.ssh.program, "/").args([
            "-T",
            "-o",
            "BatchMode=yes",
            "-o",
            "ServerAliveInterval=5",
            "-o",
            "ServerAliveCountMax=4",
            "-o",
            "ConnectTimeout=30",
            "--",
            host.as_str(),
            "sh",
            "-s",
        ]);
        cmd.env = self.ssh.env.clone();
        cmd.stdin = Bytes::from(script);
        let output = self.w.processes.run(cmd).await;
        outcome(m, what, &output.exit, &output.stderr).map(|()| output.stdout)
    }
}
