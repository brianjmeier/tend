//! Reads the TypeScript tables the Rust shell keeps copies of.
//!
//! The shell is deliberately schema-free almost everywhere: `uds.rs` moves
//! bytes and `canvas_stream.rs` moves frames, and neither knows a single field
//! name. Two places are exceptions, and both of them compare exact sentences:
//!
//! - `daemon.rs` accepts a degraded daemon's health only when its
//!   `(code, message)` pair is one of three exact pairings — the TypeScript
//!   side of that table lives in `src/wire-vocabulary.ts`.
//! - `attachment.rs` *writes* `ATTACHMENT_UNAVAILABLE_MESSAGE`, and the
//!   renderer's hand-rolled decoder in `ui/src/tauri-client.ts` accepts the
//!   attachment failure event only when the sentence matches byte for byte.
//!
//! Neither gate can see the other's language. `bun test` goes green on a Rust
//! reword and `cargo test` goes green on a TypeScript one, and the person doing
//! the rewording sees nothing at all. Single-sourcing the vocabulary in
//! `src/wire-vocabulary.ts` *raised* that risk rather than lowering it: the
//! reword used to mean touching several files, and the friction was the only
//! thing likely to surface the Rust copy.
//!
//! So this module reads the TypeScript sources at compile time — `include_str!`
//! is the load-bearing part, because it makes editing a `.ts` file rebuild this
//! crate — and hands the parsed literals to tests in both `daemon.rs` and
//! `attachment.rs`. The parsers below fail loudly when they cannot find what
//! they came for: a ratchet that silently finds nothing is worse than none.

const WIRE_VOCABULARY_SOURCE: &str = include_str!("../../src/wire-vocabulary.ts");
const TAURI_CLIENT_SOURCE: &str = include_str!("../../ui/src/tauri-client.ts");
const CLIENT_SOURCE: &str = include_str!("../../ui/src/client.ts");

/// Every double-quoted literal in `text`, in source order, unescaped just
/// enough to compare against a Rust `&str` (`\"` and `\\`).
fn quoted_literals(text: &str) -> Vec<String> {
    let mut literals = Vec::new();
    let mut characters = text.chars();
    while let Some(character) = characters.next() {
        if character != '"' {
            continue;
        }
        let mut literal = String::new();
        loop {
            match characters.next() {
                None => return literals,
                Some('"') => break,
                Some('\\') => match characters.next() {
                    None => return literals,
                    Some(escaped) => literal.push(escaped),
                },
                Some(other) => literal.push(other),
            }
        }
        literals.push(literal);
    }
    literals
}

fn strip_line_comments(text: &str) -> String {
    text.lines()
        .map(|line| line.trim_start())
        .filter(|line| !line.starts_with("//") && !line.starts_with('*') && !line.starts_with("/*"))
        .collect::<Vec<_>>()
        .join("\n")
}

/// The `code -> message` rows of `DAEMON_STATUS_ISSUE_WIRE_MESSAGES`, in
/// declaration order.
pub(crate) fn daemon_status_issue_wire_messages() -> Vec<(String, String)> {
    const ANCHOR: &str = "export const DAEMON_STATUS_ISSUE_WIRE_MESSAGES = {";
    let start = WIRE_VOCABULARY_SOURCE.find(ANCHOR).unwrap_or_else(|| {
        panic!(
            "src/wire-vocabulary.ts no longer declares DAEMON_STATUS_ISSUE_WIRE_MESSAGES. \
             src-tauri/src/daemon.rs holds a byte-for-byte copy of that table and cannot \
             check itself against a table it cannot find — repoint this reader, do not \
             delete the check."
        )
    });
    let rest = &WIRE_VOCABULARY_SOURCE[start + ANCHOR.len()..];
    let end = rest.find("} as const").unwrap_or_else(|| {
        panic!(
            "DAEMON_STATUS_ISSUE_WIRE_MESSAGES in src/wire-vocabulary.ts no longer closes with \
             `}} as const`, so src-tauri/src/daemon.rs cannot read the table it copies."
        )
    });
    let literals = quoted_literals(&strip_line_comments(&rest[..end]));
    assert!(
        !literals.is_empty() && literals.len() % 2 == 0,
        "could not read code/message pairs out of DAEMON_STATUS_ISSUE_WIRE_MESSAGES in \
         src/wire-vocabulary.ts (found {} string literals). src-tauri/src/daemon.rs copies \
         those exact sentences; fix this reader rather than dropping the comparison.",
        literals.len()
    );
    literals
        .chunks(2)
        .map(|pair| (pair[0].clone(), pair[1].clone()))
        .collect()
}

/// Every sentence the renderer spells out for the attachment failure event.
///
/// Returned as `(file, sentence)` so a mismatch can name the exact file that
/// has to change.
pub(crate) fn renderer_attachment_sentences() -> Vec<(&'static str, String)> {
    let mut found = Vec::new();
    for (path, source) in [
        ("ui/src/tauri-client.ts", TAURI_CLIENT_SOURCE),
        ("ui/src/client.ts", CLIENT_SOURCE),
    ] {
        for literal in quoted_literals(source) {
            if literal.starts_with("The Tend session attachment") {
                found.push((path, literal));
            }
        }
    }
    assert!(
        !found.is_empty(),
        "neither ui/src/tauri-client.ts nor ui/src/client.ts spells an attachment sentence any \
         more. src-tauri/src/attachment.rs writes ATTACHMENT_UNAVAILABLE_MESSAGE and the \
         renderer's decoder accepts the failure event only on an exact match — repoint this \
         reader, do not delete the check."
    );
    found
}
