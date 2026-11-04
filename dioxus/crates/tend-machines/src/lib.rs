//! One-shot machine work: the remote user service under the Rust app's own name and data folder,
//! the build it runs, the files it holds, the memory floor on this machine, and the `Links` every
//! reader of another machine finds its link in. Each piece of remote work is one script run through
//! the machine's `Pipe::run`, answered once: a reply lost on the way back says the work may have run
//! and is never sent again by itself (a press runs it again, and every script is safe to run twice).

mod memory;

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use tend_link::{Link, LinkCredential, LinkFault, Pipe};
use tend_state::{CommitFault, Doc, Key, Writer};
use tend_wire::r#gen::types::MemoryFacts;
use tend_wire::next::{Answer, Done, LinkState, MachineFault, MachineReason, MachineVerb, Refusal, RefusalKind, closest};
use tend_wire::stream::BuildId;
use tend_world::{Bytes, Exit, Install, MachineId, Output, World};
use tokio::sync::watch;

/// The part of the state document that keeps the person's floor for this machine.
const FLOOR: &str = "machines/floor";

pub use memory::{
    ADMITTED_SETTLE, Admission, AgentAdmitted, CONVERSATION_START_BYTES, HEAD_PATIENCE, MemoryAsk, MemoryReading, START_FLOOR_BYTES, START_SAMPLE, StartedBy,
    WAITING_RECHECK, derived_floor, read_memory,
};

/// One file a machine holds for the person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MachineFile {
    pub name: String,
    pub bytes: u64,
}

pub type MachineFiles = Result<Vec<MachineFile>, Refusal>;

/// The command each lane of a link runs on a machine `install`'s daemon started, from that
/// machine's home folder: the staged build's `link`, which hands the lane to the daemon there.
pub fn far_command(install: &Install) -> Vec<String> {
    vec![format!("{}/current/tend-daemon", data_in_home(install)), "link".to_owned()]
}

/// The lines that point a machine's `current` at its staged build `to`, refused when `to` is not staged.
fn switch_line(to: &BuildId) -> String {
    format!(
        "[ -x \"$data/builds/{to}/tend-daemon\" ] || {{ echo \"build {to} is not staged in $data/builds\" >&2; exit 3; }}\n\
         ln -sfn \"builds/{to}\" \"$data/current\"\n",
        to = to.as_str(),
    )
}

/// A machine's data folder for `install`'s bundle, from its home folder.
fn data_in_home(install: &Install) -> String {
    format!(".local/share/{}", install.bundle_id.as_str())
}

pub struct Machines {
    w: World,
    install: Install,
    links: watch::Sender<BTreeMap<MachineId, Arc<Link>>>,
    pipes: Mutex<BTreeMap<MachineId, Arc<dyn Pipe>>>,
    memory: Arc<memory::Memory>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn refused(kind: RefusalKind, why: String) -> Refusal {
    Refusal { kind, why }
}

impl Machines {
    /// `links` is the sender of the `Links` every reader gets; this machine's memory is read through
    /// `w` (`read_memory`), and while it cannot be read no start waits for memory.
    pub fn new(w: World, install: Install, links: watch::Sender<BTreeMap<MachineId, Arc<Link>>>) -> Machines {
        Machines { memory: memory::Memory::new(w.clone()), w, install, links, pipes: Mutex::new(BTreeMap::new()) }
    }

    /// Starts `m`'s link over `pipe`, which runs `m`'s work too; a machine already linked keeps its
    /// one link and runs its work over the new pipe.
    pub fn add(&self, m: MachineId, pipe: Arc<dyn Pipe>) {
        lock(&self.pipes).insert(m.clone(), Arc::clone(&pipe));
        self.links.send_if_modified(|links| {
            let fresh = !links.contains_key(&m);
            if fresh {
                links.insert(m.clone(), Arc::new(Link::start(m, pipe, self.w.clone())));
            }
            fresh
        });
    }

    /// Whether `m` is linked.
    pub fn is_linked(&self, m: &MachineId) -> bool {
        self.links.borrow().contains_key(m)
    }

    /// Drops `m`'s link; it ends once the last reader lets its `Arc` go.
    pub fn remove(&self, m: &MachineId) {
        lock(&self.pipes).remove(m);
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
        self.answer(m, "provisioning", script, Done::new("provisioned", m.as_str()).with("service", unit)).await
    }

    /// Points `m`'s service at the staged build `to` and restarts it.
    pub async fn update(&self, m: &MachineId, to: BuildId) -> Answer {
        let unit = self.unit();
        let script = format!("{data}\n{switch}systemctl --user restart {unit}\n", data = self.data_line(), switch = switch_line(&to));
        self.answer(m, "the update", script, Done::new("updated", m.as_str()).with("build", to.as_str())).await
    }

    /// The files `m` holds for the person, in its data folder's `files`.
    pub async fn files(&self, m: &MachineId) -> MachineFiles {
        let script = format!(
            "{data}\n[ -d \"$data/files\" ] || exit 0\ncd \"$data/files\"\n\
             for f in *; do [ -f \"$f\" ] && printf '%s\\t%s\\0' \"$(wc -c < \"$f\" | tr -d ' ')\" \"$f\"; done; exit 0\n",
            data = self.data_line(),
        );
        let listed = self.run(m, "listing its files", script).await?;
        Ok(listed
            .split(|byte| *byte == 0)
            .filter_map(|entry| {
                let entry = String::from_utf8_lossy(entry);
                let (bytes, name) = entry.split_once('\t')?;
                Some(MachineFile { name: name.to_owned(), bytes: bytes.parse().ok()? })
            })
            .collect())
    }

    /// Starts the staged build's daemon on `m`, handing it this link's `credential` on its input: it
    /// takes over from a daemon already serving there and proves `m`'s lanes with it from then on.
    pub async fn start(&self, m: &MachineId, credential: &LinkCredential) -> Answer {
        self.answer(m, "the start", self.start_script("", credential), Done::new("started", m.as_str())).await
    }

    /// The script that starts the staged build's daemon after `before`. The credential is the input
    /// a here-document hands the daemon: never its command line, and never a line the shell runs,
    /// since a failed `exec` ends a script.
    fn start_script(&self, before: &str, credential: &LinkCredential) -> String {
        format!(
            "{data}\n{before}[ -x \"$data/current/tend-daemon\" ] || {{ echo \"no build is staged in $data/current\" >&2; exit 3; }}\n\
             exec \"$data/current/tend-daemon\" start <<'TEND'\n{line}\nTEND\n",
            data = self.data_line(),
            line = credential.line(),
        )
    }

    /// The person's press on `m`, as TS meant each verb for what runs on a machine. Reconnect
    /// dials it now. Restart starts its daemon again once it has stopped, and is refused while it
    /// runs. Reload starts it again while it runs, on the build `m` has staged, the new daemon
    /// taking over its sessions; refused once it has stopped. Sync moves `m` onto `here`, the
    /// build this daemon runs, staged on `m` already: the link reads updating until the new daemon
    /// answers, or the sync is refused. While `m` updates only Reconnect runs.
    pub async fn press(&self, m: &MachineId, verb: MachineVerb, credential: &LinkCredential, here: &BuildId) -> Answer {
        let link = {
            let links = self.links.borrow();
            let Some(link) = links.get(m).cloned() else {
                let closest = closest(m.as_str(), links.keys().map(MachineId::as_str));
                return Answer::Refused(refused(RefusalKind::Unknown { closest }, format!("Tend links no machine {m}")));
            };
            link
        };
        let standing = link.state().borrow().clone();
        let runs = standing.runs();
        let invalid = |why: String| Answer::Refused(refused(RefusalKind::Invalid, why));
        match verb {
            MachineVerb::Reconnect => {
                link.redial();
                Answer::Done(Done::new("redialled", m.as_str()))
            }
            _ if standing == LinkState::Updating => invalid(format!("{m} is updating; try again when it is back")),
            MachineVerb::Restart if runs => invalid(format!("{m}'s daemon is running: Reload starts it again")),
            MachineVerb::Reload if !runs => invalid(format!("{m}'s daemon is not running: Restart starts it")),
            MachineVerb::Restart | MachineVerb::Reload => self.start(m, credential).await,
            MachineVerb::Sync => {
                link.updating(true);
                let done = Done::new("synced", m.as_str()).with("build", here.as_str());
                let answer = self.answer(m, "the sync", self.start_script(&switch_line(here), credential), done).await;
                if matches!(answer, Answer::Refused(_)) {
                    link.updating(false);
                }
                answer
            }
        }
    }

    /// Restarts `m`'s service on the build it runs now.
    pub async fn restart_service(&self, m: &MachineId) -> Answer {
        let script = format!("set -eu\nsystemctl --user restart {}\n", self.unit());
        self.answer(m, "the restart", script, Done::new("restarted", m.as_str())).await
    }

    /// Whether a start may go ahead on this machine now; ask again while it waits.
    pub async fn admit(&self, ask: MemoryAsk) -> Admission {
        self.memory.admit(ask).await
    }

    /// Takes a start that no longer wants to run out of the line.
    pub fn withdraw(&self, owner: &str, key: &str) {
        self.memory.withdraw(owner, key);
    }

    /// An admitted start's work runs, so the machine counts what it holds from now on.
    pub fn settle(&self, owner: &str, key: &str) {
        self.memory.settle(owner, key);
    }

    /// The agent start `key` of `program` waits in the line until memory lets it go, asking what
    /// that program was seen to hold; `on_waiting` runs once if it has to wait. Dropped while it
    /// waits, it leaves the line.
    pub async fn wait(&self, key: &str, program: &str, by: StartedBy, on_waiting: impl FnOnce()) -> AgentAdmitted {
        self.memory.wait(key, program, by, on_waiting).await
    }

    /// The agent start `key` goes ahead of every other, as one something waits on: now when it
    /// waits, else once it joins the line.
    pub fn ahead(&self, key: &str) {
        self.memory.ahead(key);
    }

    /// What an agent start of `program` asks now.
    pub fn bytes_of(&self, program: &str) -> u64 {
        self.memory.bytes_of(program)
    }

    /// The person's floor the state document keeps, in effect from now.
    pub fn floor_from(&self, doc: &Doc) {
        let kept = Key::parse(FLOOR).ok().and_then(|key| doc.get::<u64>(&key).ok().flatten());
        self.memory.set_floor(kept.as_deref().copied());
    }

    /// The person's floor, or none for a quarter of the machine's memory: kept over `writer` for
    /// the next daemon, then in effect.
    ///
    /// # Errors
    /// The commit that did not land, with the floor as it was.
    pub async fn set_floor(&self, writer: &Writer, bytes: Option<u64>) -> Result<(), CommitFault> {
        let key = Key::parse(FLOOR).map_err(|error| CommitFault(std::io::Error::other(error.to_string())))?;
        let written = writer
            .try_commit(|doc| match bytes {
                Some(bytes) => doc.put(key, bytes),
                None => {
                    doc.remove(&key);
                    Ok(())
                }
            })
            .await?;
        written.map_err(|error| CommitFault(error.into()))?;
        self.memory.set_floor(bytes);
        Ok(())
    }

    /// This machine's memory as read now, the floor in effect, and the line; none while it cannot
    /// be read.
    pub async fn memory(&self) -> Option<MemoryFacts> {
        self.memory.facts().await
    }

    fn unit(&self) -> String {
        format!("{}.service", self.install.launchd_label)
    }

    fn data_line(&self) -> String {
        format!("set -eu\ndata=\"$HOME/{}\"", data_in_home(&self.install))
    }

    fn service(&self) -> String {
        let data = format!("%h/{}", data_in_home(&self.install));
        format!(
            "[Unit]\nDescription=Tend daemon ({bundle})\n\n[Service]\nExecStart={data}/current/tend-daemon\nRestart=on-failure\n\n\
             [Install]\nWantedBy=default.target\n",
            bundle = self.install.bundle_id.as_str(),
        )
    }

    /// `run`, answered `done` when it succeeds.
    async fn answer(&self, m: &MachineId, what: &str, script: String, done: Done) -> Answer {
        self.run(m, what, script).await.map_or_else(Answer::Refused, |_| Answer::Done(done))
    }

    /// Runs `script` once on `m` through its pipe and hands back what it printed.
    async fn run(&self, m: &MachineId, what: &str, script: String) -> Result<Bytes, Refusal> {
        let pipe = lock(&self.pipes).get(m).cloned();
        let Some(pipe) = pipe else {
            let closest = closest(m.as_str(), lock(&self.pipes).keys().map(MachineId::as_str));
            return Err(refused(RefusalKind::Unknown { closest }, format!("Tend knows no machine {m}")));
        };
        let started = self.w.clock.now();
        match pipe.run(m, Bytes::from(script)).await {
            Ok(Output { exit: Exit::Code(0), stdout, .. }) => Ok(stdout),
            Ok(Output { stderr, .. }) => Err(refused(RefusalKind::Invalid, format!("{m} refused {what}: {}", String::from_utf8_lossy(&stderr).trim()))),
            Err(fault) => {
                // A run is sent before its connection can drop, so a lost reply may have run.
                let reason = if fault == LinkFault::Unreachable { MachineReason::Deadline } else { fault.into() };
                let fault = MachineFault { id: m.as_str().to_owned(), procedure: what.to_owned(), reason, waited: self.w.clock.now().since(started) };
                Err(refused(RefusalKind::Machine(fault.clone()), fault.to_string()))
            }
        }
    }
}
