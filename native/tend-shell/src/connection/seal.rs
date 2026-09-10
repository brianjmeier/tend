//! The seal, the phone's half (the native port of `tend/apps/daemon/src/phone/seal.ts`; that
//! file is the reference and its comments the design).
//!
//!   phone → home   hello    = [1][phone's ephemeral point][fingerprint the phone expects]
//!   home  → phone  welcome  = [1][home's static point][home's ephemeral point][a sealed empty frame]
//!
//! Two P-256 agreements — the phone's ephemeral against the home's static
//! key, then against the home's ephemeral — feed HKDF-SHA256 salted with
//! SHA-256 of the transcript (hello ‖ static point ‖ ephemeral point); out
//! come one AES-256-GCM key per direction. Each direction counts its frames
//! from zero into the nonce's last eight bytes, so a replayed, dropped, or
//! reordered frame breaks the seal instead of passing.

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use hkdf::Hkdf;
use p256::ecdh::EphemeralSecret;
use p256::elliptic_curve::sec1::ToEncodedPoint;
use p256::PublicKey;
use rand_core::OsRng;
use sha2::{Digest, Sha256};

pub const SEAL_VERSION: u8 = 1;
pub const FINGERPRINT_BYTES: usize = 20;
const POINT_BYTES: usize = 65;
const TAG_BYTES: usize = 16;
const HELLO_BYTES: usize = 1 + POINT_BYTES + FINGERPRINT_BYTES;
const WELCOME_BYTES: usize = 1 + POINT_BYTES + POINT_BYTES + TAG_BYTES;
const HKDF_INFO: &[u8] = b"tend seal v1";
/// A frame through the seal is one AEAD message (seal.ts's bound).
pub const SEAL_FRAME_BOUND: usize = crate::request_limits::REQUEST_FRAME_BOUND;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SealBroken(pub String);

impl std::fmt::Display for SealBroken {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "The seal is broken: {}.", self.0)
    }
}

impl std::error::Error for SealBroken {}

const BASE32: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";

/// The fingerprint's 32 letters from its 20 bytes — the QR's spelling.
pub fn base32_encode(bytes: &[u8]) -> String {
    let mut bits = 0u32;
    let mut value = 0u32;
    let mut out = String::new();
    for &byte in bytes {
        value = (value << 8) | u32::from(byte);
        bits += 8;
        while bits >= 5 {
            out.push(BASE32[((value >> (bits - 5)) & 31) as usize] as char);
            bits -= 5;
        }
    }
    if bits > 0 {
        out.push(BASE32[((value << (5 - bits)) & 31) as usize] as char);
    }
    out
}

/// The phone only ever reads a fingerprint — the QR carries the home's.
pub fn base32_decode(text: &str) -> Option<Vec<u8>> {
    let mut bits = 0u32;
    let mut value = 0u32;
    let mut out = Vec::new();
    for letter in text.bytes() {
        let index = BASE32.iter().position(|&b| b == letter)? as u32;
        value = (value << 5) | index;
        bits += 5;
        if bits >= 8 {
            out.push(((value >> (bits - 8)) & 255) as u8);
            bits -= 8;
        }
    }
    Some(out)
}

#[allow(clippy::expect_used, reason = "a SHA-256 digest is 32 bytes, longer than the fingerprint it is cut to")]
fn fingerprint_bytes(point: &[u8]) -> [u8; FINGERPRINT_BYTES] {
    Sha256::digest(point)[..FINGERPRINT_BYTES].try_into().expect("a digest is longer than a fingerprint")
}

fn nonce_for(counter: u64) -> [u8; 12] {
    let mut nonce = [0u8; 12];
    nonce[4..].copy_from_slice(&counter.to_be_bytes());
    nonce
}

/// One direction's key and count — split so the reader and the writer of
/// a line each own theirs without a lock between them.
pub struct Sealer {
    key: Aes256Gcm,
    sent: u64,
}

pub struct Opener {
    key: Aes256Gcm,
    heard: u64,
}

impl Sealer {
    pub fn seal(&mut self, plain: &[u8]) -> Result<Vec<u8>, SealBroken> {
        if plain.len() > SEAL_FRAME_BOUND {
            return Err(SealBroken("a frame larger than the seal carries".into()));
        }
        let nonce = nonce_for(self.sent);
        self.sent += 1;
        self.key
            .encrypt(Nonce::from_slice(&nonce), plain)
            .map_err(|_| SealBroken("a frame could not be sealed".into()))
    }
}

impl Opener {
    pub fn open(&mut self, sealed: &[u8]) -> Result<Vec<u8>, SealBroken> {
        if sealed.len() < TAG_BYTES {
            return Err(SealBroken("a frame too short to be sealed".into()));
        }
        if sealed.len() > SEAL_FRAME_BOUND + TAG_BYTES {
            return Err(SealBroken("a frame larger than the seal carries".into()));
        }
        let nonce = nonce_for(self.heard);
        let plain = self
            .key
            .decrypt(Nonce::from_slice(&nonce), sealed)
            .map_err(|_| SealBroken("a frame that is not the next one from the other end".into()))?;
        self.heard += 1;
        Ok(plain)
    }
}

/// The phone's hello, waiting for its welcome.
pub struct PhoneHello {
    ephemeral: EphemeralSecret,
    hello: Vec<u8>,
    expected: [u8; FINGERPRINT_BYTES],
}

impl PhoneHello {
    pub fn new(fingerprint: &str) -> Result<Self, SealBroken> {
        let expected: [u8; FINGERPRINT_BYTES] = base32_decode(fingerprint)
            .filter(|_| fingerprint.len() == 32)
            .and_then(|bytes| bytes.try_into().ok())
            .ok_or_else(|| SealBroken("that is not a home's fingerprint".into()))?;
        let ephemeral = EphemeralSecret::random(&mut OsRng);
        let point = ephemeral.public_key().to_encoded_point(false);
        let mut hello = Vec::with_capacity(HELLO_BYTES);
        hello.push(SEAL_VERSION);
        hello.extend_from_slice(point.as_bytes());
        hello.extend_from_slice(&expected);
        Ok(Self { ephemeral, hello, expected })
    }

    pub fn hello(&self) -> &[u8] {
        &self.hello
    }

    /// The home's welcome: refused unless it came from the fingerprint's holder.
    pub fn finish(self, welcome: &[u8]) -> Result<(Sealer, Opener), SealBroken> {
        if welcome.len() != WELCOME_BYTES || welcome[0] != SEAL_VERSION {
            return Err(SealBroken("not a welcome this seal knows".into()));
        }
        let static_point = &welcome[1..1 + POINT_BYTES];
        let ephemeral_point = &welcome[1 + POINT_BYTES..1 + 2 * POINT_BYTES];
        let proof = &welcome[1 + 2 * POINT_BYTES..];
        if fingerprint_bytes(static_point) != self.expected {
            return Err(SealBroken("the welcome is another home's".into()));
        }
        let home_static = PublicKey::from_sec1_bytes(static_point)
            .map_err(|_| SealBroken("the welcome's points are not on the curve".into()))?;
        let home_ephemeral = PublicKey::from_sec1_bytes(ephemeral_point)
            .map_err(|_| SealBroken("the welcome's points are not on the curve".into()))?;
        let es = self.ephemeral.diffie_hellman(&home_static);
        let ee = self.ephemeral.diffie_hellman(&home_ephemeral);
        let (phone_to_home, home_to_phone) =
            derive_keys(&es, &ee, &transcript_of(&self.hello, static_point, ephemeral_point))?;
        let sealer = Sealer { key: phone_to_home, sent: 0 };
        let mut opener = Opener { key: home_to_phone, heard: 0 };
        let opened = opener.open(proof)?;
        if !opened.is_empty() {
            return Err(SealBroken("the welcome's proof is not empty".into()));
        }
        Ok((sealer, opener))
    }
}


/// The transcript both ends salt their keys with: hello ‖ static point ‖ ephemeral point.
fn transcript_of(hello: &[u8], static_point: &[u8], ephemeral_point: &[u8]) -> Vec<u8> {
    let mut transcript = Vec::with_capacity(HELLO_BYTES + 2 * POINT_BYTES);
    transcript.extend_from_slice(hello);
    transcript.extend_from_slice(static_point);
    transcript.extend_from_slice(ephemeral_point);
    transcript
}

/// Both directions' keys from the two agreements and the transcript:
/// `(phone → home, home → phone)`, the order `seal.ts`'s `keysFor` cuts them in.
fn derive_keys(
    es: &p256::ecdh::SharedSecret,
    ee: &p256::ecdh::SharedSecret,
    transcript: &[u8],
) -> Result<(Aes256Gcm, Aes256Gcm), SealBroken> {
    let mut ikm = Vec::with_capacity(64);
    ikm.extend_from_slice(es.raw_secret_bytes());
    ikm.extend_from_slice(ee.raw_secret_bytes());
    let salt = Sha256::digest(transcript);
    let hkdf = Hkdf::<Sha256>::new(Some(&salt), &ikm);
    let mut bits = [0u8; 64];
    hkdf.expand(HKDF_INFO, &mut bits)
        .map_err(|_| SealBroken("the keys could not be derived".into()))?;
    let phone_to_home = Aes256Gcm::new_from_slice(&bits[..32])
        .map_err(|_| SealBroken("the keys could not be derived".into()))?;
    let home_to_phone = Aes256Gcm::new_from_slice(&bits[32..])
        .map_err(|_| SealBroken("the keys could not be derived".into()))?;
    Ok((phone_to_home, home_to_phone))
}

/// The home's half of the seal — `seal.ts`'s `homeSeal`, ported so a
/// Rust test can stand in for a home without a Bun process: the fault
/// harness's mock door speaks it. The mobile shell itself is only ever a
/// phone; nothing in production constructs one.
pub struct HomeSeal {
    /// The home's static key; `EphemeralSecret` because the crate offers no
    /// other secret with an agreement on it, reused across every hello.
    key: EphemeralSecret,
    static_point: Vec<u8>,
}

impl Default for HomeSeal {
    fn default() -> Self {
        Self::new()
    }
}

impl HomeSeal {
    pub fn new() -> Self {
        let key = EphemeralSecret::random(&mut OsRng);
        let static_point = key.public_key().to_encoded_point(false).as_bytes().to_vec();
        Self { key, static_point }
    }

    /// The fingerprint a phone expects: the QR's 32 letters.
    pub fn fingerprint(&self) -> String {
        base32_encode(&fingerprint_bytes(&self.static_point))
    }

    /// Read a hello, answer a welcome, hold the line: the home's sealer
    /// (home → phone) and opener (phone → home). The welcome's proof spends
    /// the sealer's first count, as the phone's `finish` expects.
    pub fn welcome(&self, hello: &[u8]) -> Result<(Vec<u8>, Sealer, Opener), SealBroken> {
        if hello.len() != HELLO_BYTES || hello[0] != SEAL_VERSION {
            return Err(SealBroken("not a hello this seal knows".into()));
        }
        let phone_point = &hello[1..1 + POINT_BYTES];
        let expected = &hello[1 + POINT_BYTES..];
        if fingerprint_bytes(&self.static_point) != expected {
            return Err(SealBroken("the phone expects another home".into()));
        }
        let phone_ephemeral = PublicKey::from_sec1_bytes(phone_point)
            .map_err(|_| SealBroken("the hello's point is not on the curve".into()))?;
        let ephemeral = EphemeralSecret::random(&mut OsRng);
        let ephemeral_point = ephemeral.public_key().to_encoded_point(false).as_bytes().to_vec();
        let es = self.key.diffie_hellman(&phone_ephemeral);
        let ee = ephemeral.diffie_hellman(&phone_ephemeral);
        let (phone_to_home, home_to_phone) =
            derive_keys(&es, &ee, &transcript_of(hello, &self.static_point, &ephemeral_point))?;
        let mut sealer = Sealer { key: home_to_phone, sent: 0 };
        let opener = Opener { key: phone_to_home, heard: 0 };
        let proof = sealer.seal(&[])?;
        let mut welcome = Vec::with_capacity(WELCOME_BYTES);
        welcome.push(SEAL_VERSION);
        welcome.extend_from_slice(&self.static_point);
        welcome.extend_from_slice(&ephemeral_point);
        welcome.extend_from_slice(&proof);
        Ok((welcome, sealer, opener))
    }
}

// ---------------------------------------------------------------------------
// What rides inside: the relay's frames, kinded.
// ---------------------------------------------------------------------------

const KIND_CONTROL: u8 = 0;
const KIND_CHUNK: u8 = 1;

pub enum Plain<'a> {
    Control(&'a str),
    Chunk { id: u32, data: &'a [u8] },
}

pub fn encode_control(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 + text.len());
    out.push(KIND_CONTROL);
    out.extend_from_slice(text.as_bytes());
    out
}

pub fn decode_plain(frame: &[u8]) -> Option<Plain<'_>> {
    let (&kind, rest) = frame.split_first()?;
    match kind {
        KIND_CONTROL => std::str::from_utf8(rest).ok().map(Plain::Control),
        KIND_CHUNK if rest.len() >= 4 => {
            let (id, data) = rest.split_at(4);
            Some(Plain::Chunk { id: u32::from_be_bytes(id.try_into().ok()?), data })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The home's half against the phone's, both in Rust: what the fault
    /// harness's mock door relies on, and a check that the two halves of the
    /// port agree with each other the way `seal.ts`'s do.
    #[test]
    fn a_rust_home_welcomes_a_rust_phone_and_both_directions_count_from_zero() {
        let home = HomeSeal::new();
        assert_eq!(home.fingerprint().len(), 32);
        let phone = PhoneHello::new(&home.fingerprint()).unwrap();
        let (welcome, mut home_sealer, mut home_opener) = home.welcome(phone.hello()).unwrap();
        let (mut phone_sealer, mut phone_opener) = phone.finish(&welcome).unwrap();
        let up = phone_sealer.seal(&encode_control("{\"t\":\"req\",\"id\":1}")).unwrap();
        assert_eq!(home_opener.open(&up).unwrap(), encode_control("{\"t\":\"req\",\"id\":1}"));
        let down = home_sealer.seal(b"\x01\x00\x00\x00\x01chunk").unwrap();
        assert_eq!(phone_opener.open(&down).unwrap(), b"\x01\x00\x00\x00\x01chunk");
        /* A replay is not the next frame. */
        assert!(phone_opener.open(&down).is_err());
        /* Another home's hello is refused, and so is a stranger's welcome. */
        let other = HomeSeal::new();
        assert_eq!(other.welcome(PhoneHello::new(&home.fingerprint()).unwrap().hello()).err().unwrap().0, "the phone expects another home");
        let stranger = PhoneHello::new(&home.fingerprint()).unwrap();
        let (bad, _, _) = other.welcome(PhoneHello::new(&other.fingerprint()).unwrap().hello()).unwrap();
        assert_eq!(stranger.finish(&bad).err().unwrap().0, "the welcome is another home's");
    }

    #[test]
    fn base32_round_trips_and_refuses_strangers() {
        let bytes = [0u8, 1, 2, 250, 251, 252, 253, 254, 255, 42];
        assert_eq!(base32_decode(&base32_encode(&bytes)).unwrap(), bytes);
        assert!(base32_decode("not-base32!").is_none());
    }

    #[test]
    fn a_fingerprint_is_32_letters() {
        let hello = PhoneHello::new("abcdefghijklmnopqrstuvwxyz234567").unwrap();
        assert_eq!(hello.hello().len(), HELLO_BYTES);
        assert_eq!(hello.hello()[0], SEAL_VERSION);
        assert!(PhoneHello::new("short").is_err());
    }

    #[test]
    fn a_welcome_of_the_wrong_shape_is_refused() {
        let hello = PhoneHello::new("abcdefghijklmnopqrstuvwxyz234567").unwrap();
        assert_eq!(
            hello.finish(&[2u8; 10]).err().unwrap(),
            SealBroken("not a welcome this seal knows".into())
        );
    }

    #[test]
    fn plain_frames_are_kinded() {
        match decode_plain(&encode_control("{\"t\":\"req\"}")).unwrap() {
            Plain::Control(text) => assert_eq!(text, "{\"t\":\"req\"}"),
            _ => panic!("a control"),
        }
        let chunk = [1u8, 0, 0, 0, 7, b'h', b'i'];
        match decode_plain(&chunk).unwrap() {
            Plain::Chunk { id, data } => {
                assert_eq!(id, 7);
                assert_eq!(data, b"hi");
            }
            _ => panic!("a chunk"),
        }
        assert!(decode_plain(&[]).is_none());
        assert!(decode_plain(&[9, 1]).is_none());
    }

    fn bytes_of(hex: &str) -> Vec<u8> {
        (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).expect("hex")).collect()
    }

    fn hex_of(bytes: &[u8]) -> String {
        bytes.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    /// The plain frames `seal.ts` writes and reads, from the one table.
    #[test]
    fn plain_frames_match_the_cross_language_vectors() {
        let cases: serde_json::Value =
            serde_json::from_str(include_str!("../../../../packages/protocol/src/seal-framing-cases.json"))
                .expect("packages/protocol/src/seal-framing-cases.json is not the shape both sides read");
        let rows = cases["plain"].as_array().expect("plain rows");
        let kinds: Vec<&str> = rows.iter().map(|row| row["kind"].as_str().expect("kind")).collect();
        for expected in ["control", "chunk", "invalid"] {
            assert!(kinds.contains(&expected), "the table carries no {expected} row");
        }
        for row in rows {
            let name = row["name"].as_str().expect("name");
            let bytes = bytes_of(row["bytes"].as_str().expect("bytes"));
            match (decode_plain(&bytes), row["kind"].as_str().expect("kind")) {
                (None, "invalid") => {}
                (Some(Plain::Control(text)), "control") => {
                    assert_eq!(text, row["text"].as_str().expect("text"), "{name}");
                    assert_eq!(encode_control(text), bytes, "{name}");
                }
                (Some(Plain::Chunk { id, data }), "chunk") => {
                    assert_eq!(u64::from(id), row["id"].as_u64().expect("id"), "{name}");
                    assert_eq!(hex_of(data), row["data"].as_str().expect("data"), "{name}");
                }
                (decoded, kind) => panic!("{name}: decoded {} where {kind} was expected", match decoded { None => "nothing", Some(Plain::Control(_)) => "a control", Some(Plain::Chunk { .. }) => "a chunk" }),
            }
        }
    }
}
