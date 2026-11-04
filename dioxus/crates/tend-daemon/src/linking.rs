//! How this daemon links the machines Home's `machines.linked` names. Each settings write takes
//! effect at once: a machine named for the first time is added to D16 over its pipe, one given
//! another host is reached again there, and one taken out is unlinked. While a machine is linked,
//! D16 keeps its daemon started: once when it is linked, and again whenever its link stays down
//! (the machine restarted, or its daemon stopped), until the link connects.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tend_link::{LinkCredential, Links};
use tend_machines::Machines;
use tend_sdk::{Answer, SettingId, Toolset};
use tend_settings::Settings;
use tend_wire::next::{GardenId, LinkState, MachinePress, Refusal, RefusalKind};
use tend_wire::stream::BuildId;
use tend_world::{MachineId, World};
use tokio::sync::watch;
use tokio::task::JoinHandle;

use crate::Reach;
use crate::sessions::lock;

/// The Home setting that names every machine this one links to: each machine's name, and the ssh
/// host that reaches it.
pub const LINKED: &str = "machines.linked";

/// How long a start waits for the machine's link to connect before it starts the daemon again: past
/// the link's longest redial.
const START_PATIENCE: Duration = Duration::from_secs(60);
/// How long a link that went down may redial by itself before its machine's daemon is started
/// again: a dropped connection to a daemon still serving reconnects well within it.
const DOWN_PATIENCE: Duration = Duration::from_secs(10);

/// What declares the person's machines as a setting, so Settings shows them and the person adds one
/// there.
pub(crate) fn linked() -> Result<Toolset, tend_wire::next::IdError> {
    let linked = tend_sdk::SettingDecl {
        id: SettingId::parse(LINKED)?,
        label: "The machines this one links to, each by its name and the ssh host that reaches it".to_owned(),
        default: serde_json::json!({}),
        control: tend_sdk::Control::Json,
    };
    Ok(Toolset { id: tend_sdk::ToolsetId::parse("machines")?, tools: Vec::new(), settings: vec![linked], secrets: Vec::new() })
}

/// A machine the setting links: the host it was reached at, and what keeps its daemon started.
struct Kept {
    host: String,
    keeping: JoinHandle<()>,
}

impl Drop for Kept {
    fn drop(&mut self) {
        self.keeping.abort();
    }
}

pub(crate) struct Linking {
    w: World,
    pub(crate) machines: Arc<Machines>,
    links: Links,
    reach: Reach,
    credential: LinkCredential,
    build: BuildId,
    kept: Mutex<BTreeMap<MachineId, Kept>>,
}

impl Linking {
    /// Links over `reach`, each lane carrying a credential drawn for this daemon start.
    /// `build` is the one this daemon runs, which a machine's Sync moves it onto.
    pub(crate) fn new(w: World, machines: Arc<Machines>, links: Links, reach: Reach, build: BuildId) -> Linking {
        let credential = LinkCredential::mint(&w);
        Linking { w, machines, links, reach, credential, build, kept: Mutex::default() }
    }

    /// The person's press on a linked machine (D16's `press`), its daemon started with this
    /// daemon start's credential.
    pub(crate) async fn press(&self, press: MachinePress) -> Answer {
        match MachineId::parse(&press.machine) {
            Ok(m) => self.machines.press(&m, press.verb, &self.credential, &self.build).await,
            Err(error) => Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("{} names no machine: {error}", press.machine) }),
        }
    }

    /// Links the machines `settings` names now, each at its host, and unlinks every other machine
    /// it linked. A machine linked another way (the parts') is left as it is.
    pub(crate) fn link(&self, settings: &Settings, garden: &GardenId) {
        let named = match settings.read::<BTreeMap<String, String>>(garden, &SettingId::from_static(LINKED)) {
            Ok(named) => named,
            Err(refusal) => return tracing::warn!(why = refusal.why, "Home's {LINKED} names no machine this daemon can link"),
        };
        let named: BTreeMap<MachineId, String> = named
            .into_iter()
            .filter_map(|(name, host)| match MachineId::parse(&name) {
                Ok(m) => Some((m, host)),
                Err(error) => {
                    tracing::warn!(%name, %error, "{LINKED} names a machine by a name that is not one");
                    None
                }
            })
            .collect();
        let mut kept = lock(&self.kept);
        let gone: Vec<MachineId> = kept.iter().filter(|(m, was)| named.get(*m) != Some(&was.host)).map(|(m, _)| m.clone()).collect();
        for m in gone {
            kept.remove(&m);
            self.machines.remove(&m);
        }
        for (m, host) in named {
            if kept.contains_key(&m) || self.machines.is_linked(&m) {
                continue;
            }
            self.machines.add(m.clone(), (self.reach)(&m, &host, &self.credential));
            let Some(state) = self.links.borrow().get(&m).map(|link| link.state()) else { continue };
            let keeping = tokio::spawn(keep_started(self.machines.clone(), m.clone(), self.credential.clone(), state, self.w.clone()));
            kept.insert(m, Kept { host, keeping });
        }
    }
}

/// Starts `m`'s daemon, and starts it again whenever its link does not connect within
/// `START_PATIENCE` of a start or stays down past `DOWN_PATIENCE`; ends with the link.
async fn keep_started(machines: Arc<Machines>, m: MachineId, credential: LinkCredential, mut state: watch::Receiver<LinkState>, w: World) {
    loop {
        if let Answer::Refused(refusal) = machines.start(&m, &credential).await {
            tracing::warn!(%m, why = refusal.why, "the linked machine's daemon did not start");
        }
        match up_within(&mut state, &w, START_PATIENCE).await {
            Some(true) => {}
            Some(false) => continue,
            None => return,
        }
        loop {
            if state.wait_for(|link| matches!(link, LinkState::Down { .. })).await.is_err() {
                return;
            }
            match up_within(&mut state, &w, DOWN_PATIENCE).await {
                Some(true) => {}
                Some(false) => break,
                None => return,
            }
        }
        tracing::warn!(%m, "the linked machine's link stayed down; starting its daemon again");
    }
}

/// Whether the link is up (anything but down) within `patience`; none once the link has ended.
async fn up_within(state: &mut watch::Receiver<LinkState>, w: &World, patience: Duration) -> Option<bool> {
    let deadline = w.clock.now() + patience;
    tokio::select! {
        up = state.wait_for(|link| !matches!(link, LinkState::Down { .. })) => up.ok().map(|_| true),
        () = w.timers.sleep_until(deadline) => Some(false),
    }
}
