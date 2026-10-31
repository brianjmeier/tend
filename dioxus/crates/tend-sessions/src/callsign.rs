//! The word pair a session is called by, derived from its id so every machine mints the same one.
//! No word is `s`, so no callsign starts with `s-` and none reads as a session id.

use std::collections::BTreeSet;

use tend_wire::next::SessionId;

const ADJECTIVES: [&str; 90] = [
    "amber", "ashen", "autumn", "bold", "brave", "brisk", "bronze", "calm", "cedar", "clever", "coral", "cosmic", "crisp", "dapper", "dawn", "deft", "dusky",
    "eager", "early", "elder", "fair", "fern", "fleet", "foggy", "frosty", "gentle", "gilded", "glad", "golden", "grand", "hardy", "hazel", "humble", "icy",
    "ivory", "jade", "jolly", "keen", "kind", "lively", "lucky", "lunar", "maple", "merry", "misty", "mossy", "nimble", "noble", "oaken", "olive", "pale",
    "plucky", "polar", "proud", "quick", "quiet", "rapid", "rosy", "ruby", "rustic", "sage", "sandy", "scarlet", "silent", "silver", "sleek", "snowy", "solar",
    "spry", "steady", "stormy", "sunny", "swift", "tawny", "tidal", "tidy", "topaz", "tranquil", "true", "velvet", "vivid", "warm", "wild", "windy", "wise",
    "witty", "woolly", "young", "zesty", "zinc",
];

const NOUNS: [&str; 90] = [
    "badger", "bear", "beaver", "bison", "crane", "cricket", "crow", "deer", "dingo", "dolphin", "eagle", "egret", "elk", "falcon", "ferret", "finch", "fox",
    "gecko", "gopher", "grouse", "hare", "hawk", "heron", "ibex", "ibis", "jackal", "jaguar", "jay", "kestrel", "kite", "koala", "lark", "lemur", "lion",
    "llama", "lynx", "magpie", "marmot", "marten", "mink", "mole", "moose", "moth", "newt", "ocelot", "orca", "oriole", "osprey", "otter", "owl", "panda",
    "panther", "parrot", "pelican", "petrel", "pika", "plover", "puffin", "puma", "quail", "rabbit", "raven", "robin", "salmon", "seal", "shrike", "skunk",
    "sparrow", "stoat", "stork", "swallow", "swan", "tapir", "tern", "thrush", "tiger", "toucan", "trout", "turtle", "vole", "walrus", "warbler", "weasel",
    "whale", "wolf", "wombat", "wren", "yak", "zebra", "zorilla",
];

const PAIRS: usize = ADJECTIVES.len() * NOUNS.len();

fn fnv1a(text: &str) -> u32 {
    text.bytes().fold(0x811c_9dc5, |hash, byte| (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193))
}

/// The first pair from the id's own that `taken` does not hold; once every pair is, `-2`, `-3`, …
pub(crate) fn mint(id: &SessionId, taken: &BTreeSet<String>) -> String {
    let start = fnv1a(id.as_str()) as usize % PAIRS;
    let called = |lap: usize, step: usize| {
        let at = (start + step) % PAIRS;
        let pair = format!("{}-{}", ADJECTIVES[at / NOUNS.len()], NOUNS[at % NOUNS.len()]);
        if lap == 1 { pair } else { format!("{pair}-{lap}") }
    };
    (1..)
        .flat_map(|lap| (0..PAIRS).map(move |step| (lap, step)))
        .map(|(lap, step)| called(lap, step))
        .find(|callsign| !taken.contains(callsign))
        .unwrap_or_default()
}

/// Why `callsign` cannot be a session's name, if it cannot.
pub(crate) fn refused(callsign: &str) -> Option<&'static str> {
    match callsign {
        "" => Some("a callsign is not empty"),
        _ if callsign.starts_with("s-") => Some("a callsign never starts with s-, which only a session id does"),
        _ if callsign.chars().any(|c| c.is_whitespace() || c.is_control()) => Some("a callsign holds no spaces or control characters"),
        _ => None,
    }
}
