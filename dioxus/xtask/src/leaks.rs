//! `cargo xtask leaks`: core crates name no product or workflow word (whole words, so `prefix` and
//! `fixture` pass while `fix` fails), except the words `xtask/leaks.toml` keeps for a crate with a
//! reason; nothing but `adapters/git` runs `git push`; no code reads the real clock, sleeps, waits on
//! a real timer, mints a random id or draws from the system's random source outside the world's real
//! adapter and the roots; and no test is ignored outside a manual lane.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use toml::Table;

use crate::workspace::{Kind, Workspace};

/// Matched case-insensitively, plurals included, except `Linear`, which is only the product when
/// capitalised.
pub const WORDS: &[&str] =
    &["github", "Linear", "supabase", "gcloud", "pr", "ticket", "lane", "lead", "review", "fix", "keeper", "station", "pantry", "coderabbit"];

/// Words a crate keeps, each with the reason it is kept.
#[derive(Debug, Default)]
pub struct Kept(BTreeMap<String, BTreeMap<String, String>>);

impl Kept {
    /// Reads `[<crate>] <word> = "<why>"` tables; a kept word with no reason is refused.
    pub fn parse(text: &str) -> Result<Kept, String> {
        let table = text.parse::<Table>().map_err(|error| format!("leaks.toml: {error}"))?;
        let mut kept = BTreeMap::new();
        for (krate, words) in table {
            let words = words.as_table().ok_or(format!("leaks.toml: [{krate}] is not a table"))?;
            let mut reasons = BTreeMap::new();
            for (word, why) in words {
                match why.as_str().map(str::trim) {
                    Some(why) if !why.is_empty() => reasons.insert(word.clone(), why.to_owned()),
                    _ => return Err(format!("leaks.toml: [{krate}] keeps `{word}` without saying why")),
                };
            }
            kept.insert(krate, reasons);
        }
        Ok(Kept(kept))
    }

    fn keeps(&self, krate: &str, word: &str) -> bool {
        self.0.get(krate).is_some_and(|words| words.contains_key(word))
    }
}

fn camel_parts(token: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut start = 0;
    let bytes = token.as_bytes();
    for i in 1..bytes.len() {
        if (bytes[i - 1].is_ascii_lowercase() || bytes[i - 1].is_ascii_digit()) && bytes[i].is_ascii_uppercase() {
            parts.push(&token[start..i]);
            start = i;
        }
    }
    parts.push(&token[start..]);
    parts
}

fn is_word(candidate: &str, word: &str) -> bool {
    if word == "Linear" {
        return candidate == "Linear" || candidate == "Linears";
    }
    let lower = candidate.to_ascii_lowercase();
    lower == word || lower.strip_suffix('s').is_some_and(|stem| stem == word) || lower.strip_suffix("es").is_some_and(|stem| stem == word)
}

/// The listed words in `text`, with their line numbers.
pub fn words_in(text: &str) -> Vec<(usize, &'static str)> {
    let mut found = Vec::new();
    for (n, line) in text.lines().enumerate() {
        for token in line.split(|c: char| !c.is_ascii_alphanumeric()).filter(|t| !t.is_empty()) {
            let parts = camel_parts(token);
            let candidates = std::iter::once(token).chain(parts.iter().copied().filter(|_| parts.len() > 1));
            for candidate in candidates {
                if let Some(word) = WORDS.iter().find(|word| is_word(candidate, word)) {
                    found.push((n + 1, *word));
                }
            }
        }
    }
    found.dedup();
    found
}

const PUSH_OWNER: &str = "adapters/git";

/// A file that runs `git push`: the words, or `git` and `push` as string literals in one file.
pub fn runs_git_push(text: &str) -> bool {
    text.contains("git push") || (text.contains("\"git\"") && text.contains("\"push\""))
}

const AMBIENT: &[&str] = &[
    "Instant::now()",
    "SystemTime::now()",
    "Timestamp::now()",
    "Zoned::now()",
    "At::now()",
    "thread::sleep(",
    "time::sleep(",
    "time::sleep_until(",
    "time::timeout(",
    "time::interval(",
    "interval_at(",
    "Uuid::new_v4()",
    "OsRng",
    "getrandom::",
];

/// Files allowed to read the real clock and sleep: the world's real adapter, its contract test, each
/// root's entries (its `main`, desktop shell and example binaries), and manual lanes, which run real
/// programs on real time.
const AMBIENT_OWNERS: &[&str] = &["crates/tend-world/src/real.rs", "crates/tend-world/tests/contract.rs"];

fn may_touch_the_world(file: &str, kind: Kind, text: &str) -> bool {
    let entry = file.ends_with("/src/main.rs") || file.ends_with("/src/desktop.rs") || file.contains("/examples/");
    AMBIENT_OWNERS.contains(&file) || (kind == Kind::Root && entry) || text.contains(MANUAL_LANE)
}

const MANUAL_LANE: &str = "#[ignore = \"manual lane";

/// Lines that read the real clock, sleep, wait on a real timer, mint a random id or draw random bytes.
pub fn ambient_in(text: &str) -> Vec<usize> {
    text.lines().enumerate().filter(|(_, line)| AMBIENT.iter().any(|call| line.contains(call))).map(|(n, _)| n + 1).collect()
}

/// Lines that ignore a test outside a named manual lane.
pub fn stray_ignores(text: &str) -> Vec<usize> {
    text.lines()
        .enumerate()
        .filter(|(_, line)| {
            let line = line.trim_start();
            line.starts_with("#[ignore") && !line.starts_with(MANUAL_LANE)
        })
        .map(|(n, _)| n + 1)
        .collect()
}

/// Every leak in the workspace.
pub fn check(ws: &Workspace, kept: &Kept) -> Vec<String> {
    let mut found = Vec::new();
    // The checks name the words they look for.
    for member in ws.members.iter().filter(|m| m.dir != "xtask") {
        let sources = crate::workspace::rust_files(&ws.root.join(&member.dir)).into_iter().filter_map(|path| Some((fs::read_to_string(&path).ok()?, path)));
        for (text, path) in sources {
            let file = path.strip_prefix(&ws.root).unwrap_or(&path).to_string_lossy().replace('\\', "/");
            if matches!(member.kind, Kind::Core | Kind::Root) {
                for (line, word) in words_in(&text.replace(MANUAL_LANE, "")) {
                    if !kept.keeps(&member.name, word) {
                        found.push(format!("{file}:{line}: `{word}` in a core crate (keep it in xtask/leaks.toml under [{}] with why)", member.name));
                    }
                }
            }
            if member.dir != PUSH_OWNER && runs_git_push(&text) {
                found.push(format!("{file}: runs `git push`; only {PUSH_OWNER} pushes"));
            }
            if !may_touch_the_world(&file, member.kind, &text) {
                for line in ambient_in(&text) {
                    found.push(format!(
                        "{file}:{line}: reads the real clock, a real timer or the system's randomness; take the World's clock, timers, ids or random"
                    ));
                }
            }
            for line in stray_ignores(&text) {
                found.push(format!("{file}:{line}: an ignored test outside a manual lane (`#[ignore = \"manual lane: ...\"]`)"));
            }
        }
    }
    found
}

/// Reads `xtask/leaks.toml` beside the workspace root.
pub fn kept_at(root: &Path) -> Result<Kept, String> {
    match fs::read_to_string(root.join("xtask/leaks.toml")) {
        Ok(text) => Kept::parse(&text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Kept::default()),
        Err(error) => Err(format!("xtask/leaks.toml: {error}")),
    }
}
