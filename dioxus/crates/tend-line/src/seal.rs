//! The seal: P-256 ECDH (the home's static key and both sides' ephemeral keys), HKDF-SHA256 over the
//! handshake's transcript, then AES-256-GCM with a counter nonce each way, so a relay carries only
//! sealed frames and a replayed, reordered or flipped one breaks the line. The phone holds only the
//! home's fingerprint, from the QR; the home's half is here too, for the home's gateway and tests.

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use hkdf::Hkdf;
use p256::ecdh::{SharedSecret, diffie_hellman};
use p256::elliptic_curve::sec1::ToEncodedPoint;
use p256::{PublicKey, SecretKey};
use sha2::{Digest, Sha256};
use tend_world::Random;

pub const SEAL_VERSION: u8 = 1;
pub const FINGERPRINT_BYTES: usize = 20;
const POINT_BYTES: usize = 65;
const TAG_BYTES: usize = 16;
const HELLO_BYTES: usize = 1 + POINT_BYTES + FINGERPRINT_BYTES;
const WELCOME_BYTES: usize = 1 + POINT_BYTES + POINT_BYTES + TAG_BYTES;
const HKDF_INFO: &[u8] = b"tend seal v1";
const UPLOAD_CHUNK_BYTES: usize = 8 * 1024 * 1024;
const REQUEST_BODY_BOUND: usize = 64 * 1024;
const fn base64_len(bytes: usize) -> usize {
    bytes.div_ceil(3) * 4
}
/// A frame through the seal is one AEAD message: the largest request (an upload chunk, base64'd, in
/// its JSON) and its kind byte, as `request-limits.ts` bounds it.
pub const SEAL_FRAME_BOUND: usize = base64_len(base64_len(UPLOAD_CHUNK_BYTES) + REQUEST_BODY_BOUND) + REQUEST_BODY_BOUND + 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SealBroken(pub String);

impl std::fmt::Display for SealBroken {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "The seal is broken: {}.", self.0)
    }
}

impl std::error::Error for SealBroken {}

fn broken(why: &str) -> SealBroken {
    SealBroken(why.to_owned())
}

const BASE32: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";

/// A fingerprint's 32 letters from its 20 bytes: the QR's spelling.
pub fn base32_encode(bytes: &[u8]) -> String {
    let (mut bits, mut value, mut out) = (0u32, 0u32, String::new());
    for &byte in bytes {
        value = (value << 8) | u32::from(byte);
        bits += 8;
        while bits >= 5 {
            out.push(char::from(BASE32[((value >> (bits - 5)) & 31) as usize]));
            bits -= 5;
        }
    }
    if bits > 0 {
        out.push(char::from(BASE32[((value << (5 - bits)) & 31) as usize]));
    }
    out
}

pub fn base32_decode(text: &str) -> Option<Vec<u8>> {
    let (mut bits, mut value, mut out) = (0u32, 0u32, Vec::new());
    for letter in text.bytes() {
        let index = u32::try_from(BASE32.iter().position(|&b| b == letter)?).ok()?;
        value = (value << 5) | index;
        bits += 5;
        if bits >= 8 {
            out.push(u8::try_from((value >> (bits - 8)) & 255).ok()?);
            bits -= 8;
        }
    }
    Some(out)
}

fn fingerprint_of(point: &[u8]) -> [u8; FINGERPRINT_BYTES] {
    let mut fingerprint = [0u8; FINGERPRINT_BYTES];
    fingerprint.copy_from_slice(&Sha256::digest(point)[..FINGERPRINT_BYTES]);
    fingerprint
}

/// A fresh secret key from the world's random bytes; a draw outside the curve's order is drawn again.
fn drawn_key(random: &dyn Random) -> SecretKey {
    loop {
        let mut bytes = [0u8; 32];
        random.fill(&mut bytes);
        if let Ok(key) = SecretKey::from_slice(&bytes) {
            return key;
        }
    }
}

fn point_of(key: &SecretKey) -> Vec<u8> {
    key.public_key().to_encoded_point(false).as_bytes().to_vec()
}

fn agree(key: &SecretKey, with: &PublicKey) -> SharedSecret {
    diffie_hellman(key.to_nonzero_scalar(), with.as_affine())
}

fn nonce_for(counter: u64) -> Nonce<aes_gcm::aead::consts::U12> {
    let mut nonce = [0u8; 12];
    nonce[4..].copy_from_slice(&counter.to_be_bytes());
    Nonce::from(nonce)
}

/// One direction's key and count, so the reader and the writer of a line each own theirs.
pub struct Sealer {
    key: Aes256Gcm,
    sent: u64,
}

pub struct Opener {
    key: Aes256Gcm,
    heard: u64,
}

impl Sealer {
    /// # Errors
    /// A frame larger than the seal carries.
    pub fn seal(&mut self, plain: &[u8]) -> Result<Vec<u8>, SealBroken> {
        if plain.len() > SEAL_FRAME_BOUND {
            return Err(broken("a frame larger than the seal carries"));
        }
        let nonce = nonce_for(self.sent);
        self.sent += 1;
        self.key.encrypt(&nonce, plain).map_err(|_| broken("a frame could not be sealed"))
    }
}

impl Opener {
    /// # Errors
    /// A frame that is not the next one sealed by the other end.
    pub fn open(&mut self, sealed: &[u8]) -> Result<Vec<u8>, SealBroken> {
        if sealed.len() < TAG_BYTES {
            return Err(broken("a frame too short to be sealed"));
        }
        if sealed.len() > SEAL_FRAME_BOUND + TAG_BYTES {
            return Err(broken("a frame larger than the seal carries"));
        }
        let plain = self.key.decrypt(&nonce_for(self.heard), sealed).map_err(|_| broken("a frame that is not the next one from the other end"))?;
        self.heard += 1;
        Ok(plain)
    }
}

/// The phone's hello, waiting for its welcome.
pub struct PhoneHello {
    ephemeral: SecretKey,
    hello: Vec<u8>,
    expected: [u8; FINGERPRINT_BYTES],
}

impl PhoneHello {
    /// # Errors
    /// `fingerprint` is not a home's 32 letters.
    pub fn new(fingerprint: &str, random: &dyn Random) -> Result<Self, SealBroken> {
        let expected: [u8; FINGERPRINT_BYTES] = base32_decode(fingerprint)
            .filter(|_| fingerprint.len() == 32)
            .and_then(|bytes| bytes.try_into().ok())
            .ok_or_else(|| broken("that is not a home's fingerprint"))?;
        let ephemeral = drawn_key(random);
        let mut hello = Vec::with_capacity(HELLO_BYTES);
        hello.push(SEAL_VERSION);
        hello.extend_from_slice(&point_of(&ephemeral));
        hello.extend_from_slice(&expected);
        Ok(Self { ephemeral, hello, expected })
    }

    pub fn hello(&self) -> &[u8] {
        &self.hello
    }

    /// The home's welcome, refused unless it came from the fingerprint's holder.
    ///
    /// # Errors
    /// A welcome of another shape, from another home, or whose proof does not open.
    pub fn finish(self, welcome: &[u8]) -> Result<(Sealer, Opener), SealBroken> {
        if welcome.len() != WELCOME_BYTES || welcome[0] != SEAL_VERSION {
            return Err(broken("not a welcome this seal knows"));
        }
        let (static_point, rest) = welcome[1..].split_at(POINT_BYTES);
        let (ephemeral_point, proof) = rest.split_at(POINT_BYTES);
        if fingerprint_of(static_point) != self.expected {
            return Err(broken("the welcome is another home's"));
        }
        let on_curve = |point| PublicKey::from_sec1_bytes(point).map_err(|_| broken("the welcome's points are not on the curve"));
        let es = agree(&self.ephemeral, &on_curve(static_point)?);
        let ee = agree(&self.ephemeral, &on_curve(ephemeral_point)?);
        let (phone_to_home, home_to_phone) = derive_keys(&es, &ee, &[&self.hello[..], static_point, ephemeral_point].concat())?;
        let mut opener = Opener { key: home_to_phone, heard: 0 };
        if !opener.open(proof)?.is_empty() {
            return Err(broken("the welcome's proof is not empty"));
        }
        Ok((Sealer { key: phone_to_home, sent: 0 }, opener))
    }
}

fn derive_keys(es: &SharedSecret, ee: &SharedSecret, transcript: &[u8]) -> Result<(Aes256Gcm, Aes256Gcm), SealBroken> {
    let ikm = [es.raw_secret_bytes().as_slice(), ee.raw_secret_bytes().as_slice()].concat();
    let salt = Sha256::digest(transcript);
    let mut bits = [0u8; 64];
    Hkdf::<Sha256>::new(Some(&salt), &ikm).expand(HKDF_INFO, &mut bits).map_err(|_| broken("the keys could not be derived"))?;
    let key = |half: &[u8]| Aes256Gcm::new_from_slice(half).map_err(|_| broken("the keys could not be derived"));
    Ok((key(&bits[..32])?, key(&bits[32..])?))
}

/// The home's half: its static key, whose fingerprint the phone holds.
pub struct HomeSeal {
    key: SecretKey,
    static_point: Vec<u8>,
}

impl HomeSeal {
    pub fn new(random: &dyn Random) -> Self {
        let key = drawn_key(random);
        let static_point = point_of(&key);
        Self { key, static_point }
    }

    /// The home's static key, for the next daemon to take this seal back with `from_secret`, so a
    /// phone that pinned it still reaches this home. Whoever holds it can be this home.
    pub fn secret(&self) -> Vec<u8> {
        self.key.to_bytes().to_vec()
    }

    /// The seal `secret` kept.
    ///
    /// # Errors
    /// Bytes that are no key on the curve.
    pub fn from_secret(secret: &[u8]) -> Result<Self, SealBroken> {
        let key = SecretKey::from_slice(secret).map_err(|_| broken("not a home's key"))?;
        let static_point = point_of(&key);
        Ok(Self { key, static_point })
    }

    /// The fingerprint a phone expects: the QR's 32 letters.
    pub fn fingerprint(&self) -> String {
        base32_encode(&fingerprint_of(&self.static_point))
    }

    /// The welcome for `hello`, with the home's sealer (its proof already sent) and opener.
    ///
    /// # Errors
    /// A hello of another shape, one expecting another home, or whose point is not on the curve.
    pub fn welcome(&self, hello: &[u8], random: &dyn Random) -> Result<(Vec<u8>, Sealer, Opener), SealBroken> {
        if hello.len() != HELLO_BYTES || hello[0] != SEAL_VERSION {
            return Err(broken("not a hello this seal knows"));
        }
        let (phone_point, expected) = hello[1..].split_at(POINT_BYTES);
        if fingerprint_of(&self.static_point) != expected {
            return Err(broken("the phone expects another home"));
        }
        let phone = PublicKey::from_sec1_bytes(phone_point).map_err(|_| broken("the hello's point is not on the curve"))?;
        let ephemeral = drawn_key(random);
        let ephemeral_point = point_of(&ephemeral);
        let es = agree(&self.key, &phone);
        let ee = agree(&ephemeral, &phone);
        let (phone_to_home, home_to_phone) = derive_keys(&es, &ee, &[hello, &self.static_point, &ephemeral_point].concat())?;
        let mut sealer = Sealer { key: home_to_phone, sent: 0 };
        let proof = sealer.seal(&[])?;
        let welcome = [&[SEAL_VERSION][..], &self.static_point, &ephemeral_point, &proof].concat();
        Ok((welcome, sealer, Opener { key: phone_to_home, heard: 0 }))
    }
}

const KIND_CONTROL: u8 = 0;
const KIND_CHUNK: u8 = 1;

/// What a sealed frame says: a control's JSON, or a chunk of answer `id`'s body.
#[derive(Debug, PartialEq, Eq)]
pub enum Plain<'a> {
    Control(&'a str),
    Chunk { id: u32, data: &'a [u8] },
}

pub fn encode_control(text: &str) -> Vec<u8> {
    [&[KIND_CONTROL][..], text.as_bytes()].concat()
}

pub fn encode_chunk(id: u32, data: &[u8]) -> Vec<u8> {
    [&[KIND_CHUNK][..], &id.to_be_bytes(), data].concat()
}

pub fn decode_plain(frame: &[u8]) -> Option<Plain<'_>> {
    let (&kind, rest) = frame.split_first()?;
    match kind {
        KIND_CONTROL => std::str::from_utf8(rest).ok().map(Plain::Control),
        KIND_CHUNK => {
            let (id, data) = rest.split_first_chunk::<4>()?;
            Some(Plain::Chunk { id: u32::from_be_bytes(*id), data })
        }
        _ => None,
    }
}
