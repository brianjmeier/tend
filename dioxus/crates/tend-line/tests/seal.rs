#![allow(clippy::unwrap_used, clippy::expect_used)]

use tend_line::seal::{HomeSeal, PhoneHello, Plain, SealBroken, base32_decode, base32_encode, decode_plain, encode_chunk, encode_control};
use tend_world::SeededRandom;

fn phone() -> SeededRandom {
    SeededRandom::new(1)
}

fn home() -> HomeSeal {
    HomeSeal::new(&SeededRandom::new(2))
}

fn broken(why: &str) -> SealBroken {
    SealBroken(why.to_owned())
}

#[test]
fn a_phone_holding_the_fingerprint_and_its_home_agree_and_both_directions_carry_bytes() {
    let home = home();
    let hello = PhoneHello::new(&home.fingerprint(), &phone()).unwrap();
    let (welcome, mut home_sealer, mut home_opener) = home.welcome(hello.hello(), &SeededRandom::new(3)).unwrap();
    let (mut phone_sealer, mut phone_opener) = hello.finish(&welcome).unwrap();

    let up = phone_sealer.seal(&encode_control(r#"{"t":"req","id":1}"#)).unwrap();
    let down = home_sealer.seal(&encode_chunk(1, b"chunk")).unwrap();

    assert_eq!(home_opener.open(&up).unwrap(), encode_control(r#"{"t":"req","id":1}"#));
    assert_eq!(phone_opener.open(&down).unwrap(), encode_chunk(1, b"chunk"));
    assert!(!up.windows(3).any(|w| w == b"req"), "what the carrier sees is not what was said");
}

#[test]
fn a_fingerprint_is_32_letters_and_the_same_for_the_same_key() {
    assert_eq!(home().fingerprint().len(), 32);
    assert_eq!(home().fingerprint(), home().fingerprint());
    assert_ne!(home().fingerprint(), HomeSeal::new(&SeededRandom::new(9)).fingerprint());
}

#[test]
fn keys_come_from_the_worlds_random_bytes() {
    let fingerprint = home().fingerprint();
    let one = PhoneHello::new(&fingerprint, &SeededRandom::new(5)).unwrap();
    let again = PhoneHello::new(&fingerprint, &SeededRandom::new(5)).unwrap();
    let other = PhoneHello::new(&fingerprint, &SeededRandom::new(6)).unwrap();

    assert_eq!(one.hello(), again.hello());
    assert_ne!(one.hello(), other.hello());
}

#[test]
fn a_phone_expecting_another_home_is_refused_before_any_agreement() {
    let other = HomeSeal::new(&SeededRandom::new(9));
    let hello = PhoneHello::new(&home().fingerprint(), &phone()).unwrap();

    assert_eq!(other.welcome(hello.hello(), &SeededRandom::new(3)).err(), Some(broken("the phone expects another home")));
}

#[test]
fn a_welcome_from_another_home_even_a_well_formed_one_does_not_finish() {
    let other = HomeSeal::new(&SeededRandom::new(9));
    let theirs = PhoneHello::new(&other.fingerprint(), &phone()).unwrap();
    let (welcome, _, _) = other.welcome(theirs.hello(), &SeededRandom::new(3)).unwrap();

    let mine = PhoneHello::new(&home().fingerprint(), &phone()).unwrap();

    assert_eq!(mine.finish(&welcome).err(), Some(broken("the welcome is another home's")));
}

#[test]
fn a_relay_that_swaps_the_ephemeral_point_breaks_the_proof() {
    let home = home();
    let hello = PhoneHello::new(&home.fingerprint(), &phone()).unwrap();
    let (mut welcome, _, _) = home.welcome(hello.hello(), &SeededRandom::new(3)).unwrap();
    let (swapped, _, _) = home.welcome(PhoneHello::new(&home.fingerprint(), &SeededRandom::new(8)).unwrap().hello(), &SeededRandom::new(4)).unwrap();
    welcome[66..131].copy_from_slice(&swapped[66..131]);

    assert_eq!(hello.finish(&welcome).err(), Some(broken("a frame that is not the next one from the other end")));
}

#[test]
fn a_hello_or_welcome_of_the_wrong_shape_or_a_fingerprint_that_is_not_one_is_refused() {
    let home = home();
    assert_eq!(home.welcome(&[1, 2, 3], &SeededRandom::new(3)).err(), Some(broken("not a hello this seal knows")));
    let hello = PhoneHello::new(&home.fingerprint(), &phone()).unwrap();
    assert_eq!(hello.finish(&[2u8; 10]).err(), Some(broken("not a welcome this seal knows")));
    assert_eq!(PhoneHello::new("short", &phone()).err(), Some(broken("that is not a home's fingerprint")));
    assert_eq!(PhoneHello::new("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", &phone()).err(), Some(broken("that is not a home's fingerprint")));
}

#[test]
fn a_flipped_byte_a_replayed_frame_and_a_reordered_frame_each_break_the_seal() {
    let home = home();
    let hello = PhoneHello::new(&home.fingerprint(), &phone()).unwrap();
    let (welcome, _, opener) = home.welcome(hello.hello(), &SeededRandom::new(3)).unwrap();
    let (mut sealer, _) = hello.finish(&welcome).unwrap();
    let first = sealer.seal(b"one").unwrap();
    let second = sealer.seal(b"two").unwrap();

    let mut flipped = first.clone();
    flipped[0] ^= 1;
    let mut opening = opener;
    assert!(opening.open(&flipped).is_err());
    assert!(opening.open(&second).is_err(), "the second frame first");
    assert_eq!(opening.open(&first).unwrap(), b"one");
    assert!(opening.open(&first).is_err(), "the first frame again");
    assert_eq!(opening.open(&[0u8; 4]).err(), Some(broken("a frame too short to be sealed")));
}

#[test]
fn base32_round_trips_and_refuses_strangers() {
    let bytes = [0u8, 1, 2, 250, 251, 252, 253, 254, 255, 42];
    assert_eq!(base32_decode(&base32_encode(&bytes)).unwrap(), bytes);
    assert!(base32_decode("not-base32!").is_none());
}

fn bytes_of(hex: &str) -> Vec<u8> {
    (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap()).collect()
}

#[test]
fn plain_frames_match_the_cross_language_vectors() {
    let cases: serde_json::Value = serde_json::from_str(include_str!("../../../../packages/protocol/src/seal-framing-cases.json")).unwrap();
    let rows = cases["plain"].as_array().unwrap();
    for kind in ["control", "chunk", "invalid"] {
        assert!(rows.iter().any(|row| row["kind"] == kind), "the table carries no {kind} row");
    }
    for row in rows {
        let name = row["name"].as_str().unwrap();
        let bytes = bytes_of(row["bytes"].as_str().unwrap());
        match (decode_plain(&bytes), row["kind"].as_str().unwrap()) {
            (None, "invalid") => {}
            (Some(Plain::Control(text)), "control") => {
                assert_eq!(text, row["text"].as_str().unwrap(), "{name}");
                assert_eq!(encode_control(text), bytes, "{name}");
            }
            (Some(Plain::Chunk { id, data }), "chunk") => {
                assert_eq!(u64::from(id), row["id"].as_u64().unwrap(), "{name}");
                assert_eq!(data, bytes_of(row["data"].as_str().unwrap()), "{name}");
                assert_eq!(encode_chunk(id, data), bytes, "{name}");
            }
            (decoded, kind) => panic!("{name}: decoded {decoded:?} where {kind} was expected"),
        }
    }
}
