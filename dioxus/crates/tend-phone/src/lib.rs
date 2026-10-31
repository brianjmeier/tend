//! The home end of the phone line: the pairing code the person shows, the phones it pairs, the
//! sealed door each phone's pipe opens on, and `gateway.*` / `devices.*`. A paired phone's requests
//! reach the home's daemon as the person's app, by D2's own routes, so the phone speaks to its home
//! as the Mac speaks to its daemon; the board resumes from the revision the phone holds.

mod door;

pub use door::{HANDSHAKE, IN_FLIGHT};

use std::collections::HashMap;
use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use tend_line::seal::HomeSeal;
use tend_serve::same_credential;
use tend_wire::r#gen::types::{GatewayStatus, GatewayStatusCode, PairedPhoneView};
use tend_wire::next::{Answer, Done, Refusal, RefusalKind};
use tend_world::{At, Instant, World};
use tokio::sync::watch;

/// How long a code the person shows stays good.
pub const PAIRING_CODE_TTL: Duration = Duration::from_secs(10 * 60);
/// Wrong codes before the one shown is burnt and the person must show a new one.
pub const PAIRING_CODE_TRIES: u32 = 5;
const ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/// The words a phone signed out reads, sealed, before its line closes.
pub const SIGNED_OUT: &str = "This phone was signed out of Tend at home; pair it again.";

/// Where a paired phone's requests go: the home daemon's socket, and the person's app credential
/// they carry there.
pub struct Daemon {
    pub socket: PathBuf,
    pub app: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct DeviceId(String);

impl DeviceId {
    pub fn new(text: impl Into<String>) -> DeviceId {
        DeviceId(text.into())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// What a phone offers to pair: the code the person shows, and a name for the phone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PairOffer {
    pub code: String,
    pub name: String,
}

struct Device {
    id: DeviceId,
    name: String,
    credential: String,
    paired_at: At,
    last_seen_at: Option<At>,
}

/// What every open door checks itself against, on every change.
struct Gate {
    enabled: bool,
    seal: Arc<HomeSeal>,
    devices: Vec<Device>,
}

impl Gate {
    fn holder(&self, credential: &str) -> Option<&Device> {
        self.devices.iter().find(|device| same_credential(credential, &device.credential))
    }
}

struct Code {
    code: String,
    until: Instant,
    expires_at: At,
}

#[derive(Default)]
struct Pairing {
    live: Option<Code>,
    wrong: u32,
}

struct Inner {
    w: World,
    daemon: Daemon,
    port: u16,
    gate: watch::Sender<Gate>,
    pairing: Mutex<Pairing>,
    connected: Mutex<HashMap<DeviceId, usize>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn letters(code: &str) -> String {
    code.chars().filter(char::is_ascii_alphanumeric).map(|c| c.to_ascii_uppercase()).collect()
}

fn refused(kind: RefusalKind, why: &str) -> Refusal {
    Refusal { kind, why: why.to_owned() }
}

/// The phone gateway. Cloned, it is the same gateway.
#[derive(Clone)]
pub struct Gateway(Arc<Inner>);

impl Gateway {
    /// A gateway, off, with a fresh seal and no phones.
    /// shortcut: the seal and the phones live in memory, so a daemon restart signs every phone out;
    /// keep them in D1's state once tend-line's `HomeSeal` can be kept.
    pub fn new(w: World, daemon: Daemon, port: u16) -> Gateway {
        let seal = Arc::new(HomeSeal::new(w.random.as_ref()));
        let gate = watch::Sender::new(Gate { enabled: false, seal, devices: Vec::new() });
        Gateway(Arc::new(Inner { w, daemon, port, gate, pairing: Mutex::default(), connected: Mutex::default() }))
    }

    /// Pairs the phone that offers the code shown now; five wrong offers burn it.
    pub async fn pair(&self, offer: PairOffer) -> Answer {
        self.paired(offer).map_or_else(Answer::Refused, |(_, done)| Answer::Done(done))
    }

    /// `pair`, handing back the phone it paired too.
    fn paired(&self, offer: PairOffer) -> Result<(DeviceId, Done), Refusal> {
        let name = offer.name.trim();
        if name.is_empty() {
            return Err(refused(RefusalKind::Invalid, "A phone pairs with a name."));
        }
        {
            let mut pairing = lock(&self.0.pairing);
            let now = self.0.w.clock.now();
            let Some(live) = pairing.live.as_ref().filter(|live| live.until > now) else {
                pairing.live = None;
                return Err(refused(RefusalKind::Gone, "Tend shows no pairing code now; show one on the Mac."));
            };
            if letters(&offer.code) != letters(&live.code) {
                pairing.wrong += 1;
                if pairing.wrong < PAIRING_CODE_TRIES {
                    return Err(refused(RefusalKind::Denied, "That is not the code Tend shows."));
                }
                pairing.live = None;
                return Err(refused(RefusalKind::Denied, "Too many wrong codes; show a new one on the Mac."));
            }
            pairing.live = None;
        }
        let mut drawn = [0u8; 32];
        self.0.w.random.fill(&mut drawn);
        let credential = drawn.iter().fold(String::with_capacity(64), |mut hex, byte| {
            let _ = write!(hex, "{byte:02x}");
            hex
        });
        let id = DeviceId(self.0.w.ids.mint().to_string());
        let device = Device { id: id.clone(), name: name.to_owned(), credential: credential.clone(), paired_at: self.0.w.clock.wall(), last_seen_at: None };
        self.0.gate.send_modify(|gate| gate.devices.push(device));
        let done = Done::new("deviceId", id.as_str()).with("credential", credential);
        Ok((id, done))
    }

    /// Forgets a phone; every line it holds open is signed out with `SIGNED_OUT`.
    pub async fn revoke(&self, d: &DeviceId) -> Answer {
        let mut closest = Vec::new();
        let gone = self.0.gate.send_if_modified(|gate| {
            let before = gate.devices.len();
            gate.devices.retain(|device| device.id != *d);
            closest = gate.devices.iter().map(|device| device.id.0.clone()).collect();
            gate.devices.len() != before
        });
        match gone {
            true => Answer::Done(Done::new("revoked", d.as_str())),
            false => Answer::Refused(refused(RefusalKind::Unknown { closest }, &format!("No phone {} is paired.", d.as_str()))),
        }
    }

    /// Shows a fresh pairing code, good for `PAIRING_CODE_TTL` (`devices.pair`).
    pub fn show_code(&self) -> GatewayStatus {
        let mut drawn = Vec::with_capacity(8);
        while drawn.len() < 8 {
            let mut byte = [0u8];
            self.0.w.random.fill(&mut byte);
            // 248 is the largest multiple of the alphabet's 31 letters below 256, so each is as likely.
            if byte[0] < 248 {
                drawn.push(char::from(ALPHABET[usize::from(byte[0]) % ALPHABET.len()]));
            }
        }
        let code = format!("{}-{}", String::from_iter(&drawn[..4]), String::from_iter(&drawn[4..]));
        let wall = self.0.w.clock.wall();
        let expires_at = wall.checked_add(PAIRING_CODE_TTL).unwrap_or(wall);
        *lock(&self.0.pairing) = Pairing { live: Some(Code { code, until: self.0.w.clock.now() + PAIRING_CODE_TTL, expires_at }), wrong: 0 };
        self.status()
    }

    /// Turns phone access on or off (`gateway.configure`); off closes every open line.
    pub fn configure(&self, enabled: bool) -> GatewayStatus {
        self.0.gate.send_if_modified(|gate| std::mem::replace(&mut gate.enabled, enabled) != enabled);
        self.status()
    }

    /// A new seal (`gateway.rekey`): every phone pinned the old one, so every phone pairs again.
    pub fn rekey(&self) -> GatewayStatus {
        let seal = Arc::new(HomeSeal::new(self.0.w.random.as_ref()));
        self.0.gate.send_modify(|gate| {
            gate.seal = seal;
            gate.devices.clear();
        });
        self.status()
    }

    pub fn status(&self) -> GatewayStatus {
        let gate = self.0.gate.borrow();
        let connected = lock(&self.0.connected);
        let now = self.0.w.clock.now();
        let code = lock(&self.0.pairing).live.as_ref().filter(|live| live.until > now).map(|live| GatewayStatusCode {
            code: live.code.clone(),
            expires_at: live.expires_at.to_string(),
            url: None,
        });
        GatewayStatus {
            enabled: gate.enabled,
            listening: false,
            port: self.0.port.into(),
            address: None,
            addresses: Vec::new(),
            away: None,
            devices: gate
                .devices
                .iter()
                .map(|device| PairedPhoneView {
                    id: device.id.0.clone(),
                    name: device.name.clone(),
                    paired_at: device.paired_at.to_string(),
                    connected: connected.get(&device.id).is_some_and(|open| *open > 0),
                    last_seen_at: device.last_seen_at.map(|at| at.to_string()),
                    last_seen_via: None,
                })
                .collect(),
            grant_convergence: None,
            code,
            fingerprint: Some(gate.seal.fingerprint()),
            lines: Vec::new(),
            relay_url: None,
        }
    }
}
