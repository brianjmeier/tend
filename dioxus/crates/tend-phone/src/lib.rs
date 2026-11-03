//! The home end of the phone line: the pairing code the person shows, the phones it pairs, the
//! sealed door each phone's pipe opens on, and `gateway.*` / `devices.*`. A paired phone's requests
//! reach the home's daemon as the person's app, by D2's own routes, so the phone speaks to its home
//! as the Mac speaks to its daemon; the board resumes from the revision the phone holds. Access, the
//! seal and the phones are kept over the state writer, so a restart or a handover signs no phone out;
//! a code shown lasts no longer than the daemon that shows it.

mod door;

pub use door::{HANDSHAKE, IN_FLIGHT};

use std::collections::HashMap;
use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tend_line::seal::HomeSeal;
use tend_serve::same_credential;
use tend_state::{Change, Key, Writer};
use tend_wire::r#gen::types::{GatewayStatus, GatewayStatusCode, PairedPhoneView};
use tend_wire::next::{Answer, Done, Refusal, RefusalKind};
use tend_world::{At, Instant, World};
use tokio::sync::watch;

/// How long a code the person shows stays good.
pub const PAIRING_CODE_TTL: Duration = Duration::from_secs(10 * 60);
/// Wrong codes before the one shown is burnt and the person must show a new one.
pub const PAIRING_CODE_TRIES: u32 = 5;
const ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/// How often what a phone was last seen doing is written, while nothing else is.
const SEEN_KEPT_EVERY: Duration = Duration::from_secs(60);

/// The part of the state document that keeps access, the seal and the phones.
const KEPT: &str = "phones/gateway";

/// The words a phone signed out reads, sealed, before its line closes.
pub const SIGNED_OUT: &str = "This phone was signed out of Tend at home; pair it again.";

/// Where a paired phone's requests go: the home daemon's socket, and the person's app credential
/// they carry there.
pub struct Daemon {
    pub socket: PathBuf,
    pub app: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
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

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Device {
    id: DeviceId,
    name: String,
    /// The hash of the credential the phone holds: only the phone holds the credential itself.
    credential: String,
    paired_at: At,
    last_seen_at: Option<At>,
}

/// What every open door checks itself against, on every change.
#[derive(Clone)]
struct Gate {
    enabled: bool,
    seal: Arc<HomeSeal>,
    devices: Vec<Device>,
}

/// The gate as the state document keeps it for the next daemon.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct KeptGate {
    enabled: bool,
    seal: String,
    devices: Vec<Device>,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::with_capacity(bytes.len() * 2), |mut hex, byte| {
        let _ = write!(hex, "{byte:02x}");
        hex
    })
}

fn unhex(text: &str) -> Option<Vec<u8>> {
    let digits = text.as_bytes().chunks(2).map(|pair| u8::from_str_radix(std::str::from_utf8(pair).ok()?, 16).ok());
    digits.collect()
}

fn credential_hash(credential: &str) -> String {
    hex(&Sha256::digest(credential.as_bytes()))
}

impl Gate {
    fn holder(&self, credential: &str) -> Option<&Device> {
        let hash = credential_hash(credential);
        self.devices.iter().find(|device| same_credential(&hash, &device.credential))
    }

    fn kept(&self) -> KeptGate {
        KeptGate { enabled: self.enabled, seal: hex(&self.seal.secret()), devices: self.devices.clone() }
    }

    /// The gate `kept` writes down, unless its seal is no key.
    fn of(kept: &KeptGate) -> Option<Gate> {
        let seal = HomeSeal::from_secret(&unhex(&kept.seal)?).ok()?;
        Some(Gate { enabled: kept.enabled, seal: Arc::new(seal), devices: kept.devices.clone() })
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
    /// The state document's one writer, which keeps the gate.
    writer: Arc<Writer>,
    /// Held while the gate changes, so changes land in the order they were made.
    changing: tokio::sync::Mutex<()>,
    /// When what a phone was last seen doing was last written.
    seen_kept: Mutex<Option<Instant>>,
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
    /// The gateway `writer` keeps; on a document with none, off, with a fresh seal and no phones,
    /// written down at once, so the seal a phone pins is the one the next daemon holds.
    pub async fn open(w: World, daemon: Daemon, port: u16, writer: Arc<Writer>) -> Gateway {
        let key = Key::parse(KEPT).ok();
        let kept = key.and_then(|key| writer.watch().borrow().get::<KeptGate>(&key).ok().flatten());
        let read = kept.as_deref().and_then(Gate::of);
        if kept.is_some() && read.is_none() {
            tracing::warn!("the kept phone seal does not read; a fresh one means every phone pairs again");
        }
        let fresh = read.is_none();
        let gate = read.unwrap_or_else(|| Gate { enabled: false, seal: Arc::new(HomeSeal::new(w.random.as_ref())), devices: Vec::new() });
        let gateway = Gateway(Arc::new(Inner {
            w,
            daemon,
            port,
            gate: watch::Sender::new(gate),
            pairing: Mutex::default(),
            connected: Mutex::default(),
            writer,
            changing: tokio::sync::Mutex::new(()),
            seen_kept: Mutex::default(),
        }));
        if fresh && let Err(refusal) = gateway.change(|_| ()).await {
            tracing::warn!(why = refusal.why, "the fresh phone seal was not kept");
        }
        gateway
    }

    /// Changes the gate as `f` does: kept for the next daemon first, then in effect; refused, it is
    /// as it was.
    async fn change<T>(&self, f: impl FnOnce(&mut Gate) -> T) -> Result<T, Refusal> {
        let _one = self.0.changing.lock().await;
        let mut next = self.0.gate.borrow().clone();
        let made = f(&mut next);
        let unkept = |why: String| refused(RefusalKind::Unreachable, &format!("Tend could not keep this: {why}"));
        let kept = next.kept();
        let key = Key::parse(KEPT).map_err(|error| unkept(error.to_string()))?;
        let mut failed = None;
        self.0
            .writer
            .commit(|doc| match doc.put(key, kept) {
                Ok(()) => Change::Write,
                Err(error) => {
                    failed = Some(error.to_string());
                    Change::Discard
                }
            })
            .await
            .map_err(|fault| unkept(fault.to_string()))?;
        if let Some(why) = failed {
            return Err(unkept(why));
        }
        self.0.gate.send_replace(next);
        Ok(made)
    }

    /// Writes what phones were last seen doing, at most once every `SEEN_KEPT_EVERY`.
    fn keep_seen(&self) {
        let now = self.0.w.clock.now();
        let due = {
            let mut kept = lock(&self.0.seen_kept);
            let due = kept.is_none_or(|at| now.since(at) >= SEEN_KEPT_EVERY);
            if due {
                *kept = Some(now);
            }
            due
        };
        if due {
            let gateway = self.clone();
            tokio::spawn(async move {
                if let Err(refusal) = gateway.change(|_| ()).await {
                    tracing::warn!(why = refusal.why, "when a phone was last seen was not kept");
                }
            });
        }
    }

    /// Pairs the phone that offers the code shown now; five wrong offers burn it.
    pub async fn pair(&self, offer: PairOffer) -> Answer {
        self.paired(offer).await.map_or_else(Answer::Refused, |(_, done)| Answer::Done(done))
    }

    /// `pair`, handing back the phone it paired too.
    async fn paired(&self, offer: PairOffer) -> Result<(DeviceId, Done), Refusal> {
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
        let credential = hex(&drawn);
        let id = DeviceId(self.0.w.ids.mint().to_string());
        let device =
            Device { id: id.clone(), name: name.to_owned(), credential: credential_hash(&credential), paired_at: self.0.w.clock.wall(), last_seen_at: None };
        self.change(|gate| gate.devices.push(device)).await?;
        let done = Done::new("deviceId", id.as_str()).with("credential", credential);
        Ok((id, done))
    }

    /// Forgets a phone; every line it holds open is signed out with `SIGNED_OUT`.
    pub async fn revoke(&self, d: &DeviceId) -> Answer {
        let known = self.0.gate.borrow().devices.iter().any(|device| device.id == *d);
        if !known {
            let closest = self.0.gate.borrow().devices.iter().map(|device| device.id.0.clone()).collect();
            return Answer::Refused(refused(RefusalKind::Unknown { closest }, &format!("No phone {} is paired.", d.as_str())));
        }
        match self.change(|gate| gate.devices.retain(|device| device.id != *d)).await {
            Ok(()) => Answer::Done(Done::new("revoked", d.as_str())),
            Err(refusal) => Answer::Refused(refusal),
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
    ///
    /// # Errors
    /// The state document's refusal, with access as it was.
    pub async fn configure(&self, enabled: bool) -> Result<GatewayStatus, Refusal> {
        self.change(|gate| gate.enabled = enabled).await?;
        Ok(self.status())
    }

    /// A new seal (`gateway.rekey`): every phone pinned the old one, so every phone pairs again.
    ///
    /// # Errors
    /// The state document's refusal, with the seal and the phones as they were.
    pub async fn rekey(&self) -> Result<GatewayStatus, Refusal> {
        let seal = Arc::new(HomeSeal::new(self.0.w.random.as_ref()));
        self.change(|gate| {
            gate.seal = seal;
            gate.devices.clear();
        })
        .await?;
        Ok(self.status())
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
