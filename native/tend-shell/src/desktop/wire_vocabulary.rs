//! Reads the TypeScript tables the Rust shell keeps copies of.
//!
//! The shell is deliberately schema-free almost everywhere: `uds.rs` moves
//! bytes and `board_stream.rs` moves frames, and neither knows a single field
//! name. Two places are exceptions, and both of them compare exact sentences:
//!
//! - `daemon.rs` accepts a degraded daemon's health only when its
//!   `(code, message)` pair is one of three exact pairings — the TypeScript
//!   side of that table lives in `packages/protocol/src/wire-vocabulary.ts`.
//! - `attachment.rs` *writes* `ATTACHMENT_UNAVAILABLE_MESSAGE`, and the
//!   renderer's hand-rolled decoder in `apps/desktop/src/tauri-client.ts` accepts the
//!   attachment failure event only when the sentence matches byte for byte.
//!
//! Neither gate can see the other's language. `bun test` goes green on a Rust
//! reword and `cargo test` goes green on a TypeScript one, and the person doing
//! the rewording sees nothing at all. Single-sourcing the vocabulary in
//! `packages/protocol/src/wire-vocabulary.ts` *raised* that risk rather than lowering it: the
//! reword used to mean touching several files, and the friction was the only
//! thing likely to surface the Rust copy.
//!
//! **This module and `packages/protocol/src/wire-contracts.test.ts` are deliberately a pair, and
//! collapsing them would undo the point.** They assert overlapping facts and
//! look like duplication to anyone counting lines. Each gate has to catch its
//! own direction: whoever rewords a `.rs` file runs `cargo`, whoever rewords a
//! `.ts` file runs `bun`, and a single ratchet leaves the other language's edit
//! unguarded — which is exactly what happened to the single-sided pin this
//! repository already had. The duplication is the mechanism, not an accident of
//! it.
//!
//! So this module reads the TypeScript sources at compile time — `include_str!`
//! is the load-bearing part, because it makes editing a `.ts` file rebuild this
//! crate — and hands the parsed literals to tests in both `daemon.rs` and
//! `attachment.rs`. The parsers below fail loudly when they cannot find what
//! they came for: a ratchet that silently finds nothing is worse than none.
//!
//! One reader is not a ratchet at all, and it is why this module is no longer
//! `#[cfg(test)]`: `tend_build_id` is read by the *running* shell, because
//! deciding whether to retire the daemon on the socket means knowing which
//! build this Tend is. It lives here because the answer belongs to the same
//! TypeScript constant everything else in this module reads. Everything else
//! stays gated to tests, so the shipped shell carries one string and no tables.

const WIRE_VOCABULARY_SOURCE: &str = include_str!("../../../../packages/protocol/src/wire-vocabulary.ts");
#[cfg(test)]
const BUILD_IDENTITY_CASES: &str = include_str!("../../../../packages/protocol/src/build-identity-cases.json");
#[cfg(test)]
const TAURI_CLIENT_SOURCE: &str = include_str!("../../../../apps/desktop/src/tauri-client.ts");
#[cfg(test)]
const CLIENT_SOURCE: &str = include_str!("../../../../packages/protocol/src/client.ts");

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

#[cfg(test)]
fn strip_line_comments(text: &str) -> String {
    text.lines()
        .map(|line| line.trim_start())
        .filter(|line| !line.starts_with("//") && !line.starts_with('*') && !line.starts_with("/*"))
        .collect::<Vec<_>>()
        .join("\n")
}

/// The build this copy of Tend was made from, read out of the TypeScript
/// constant that owns it.
///
/// `packages/protocol/src/wire-vocabulary.ts` declares `TEND_BUILD_ID`, the daemon stamps it on
/// `/v1/health`, and `daemon.rs` now compares an answering daemon's build
/// against it to decide whether to join that daemon or retire it. So the shell
/// needs the value, not just its shape — and reading it here rather than
/// restating it in Rust is what keeps a bumped version from meaning "every
/// daemon is skewed" or, worse, "no daemon ever is".
///
/// `include_str!` makes this a live read: editing the TypeScript rebuilds this
/// crate. `the_shell_and_the_wire_agree_about_which_build_this_is` pins the
/// parsed value to `CARGO_PKG_VERSION`, which `wire-contracts.test.ts` already
/// pins to `tauri.conf.json` — so the ring closes and no side can move alone.
pub(crate) fn tend_build_id() -> &'static str {
    static BUILD_ID: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    BUILD_ID.get_or_init(|| {
        const ANCHOR: &str = "export const TEND_BUILD_ID = ";
        let start = WIRE_VOCABULARY_SOURCE.find(ANCHOR).unwrap_or_else(|| {
            panic!(
                "packages/protocol/src/wire-vocabulary.ts no longer declares TEND_BUILD_ID. \
                 native/tend-shell/src/desktop/daemon.rs compares an answering daemon's build against that \
                 constant to decide whether to retire it — repoint this reader, do not delete \
                 the check, or the shell silently stops replacing outdated daemons."
            )
        });
        let rest = &WIRE_VOCABULARY_SOURCE[start + ANCHOR.len()..];
        let literal = quoted_literals(rest.lines().next().unwrap_or(""))
            .into_iter()
            .next()
            .unwrap_or_else(|| {
                panic!(
                    "TEND_BUILD_ID in packages/protocol/src/wire-vocabulary.ts is no longer a double-quoted \
                     literal on its declaring line, so native/tend-shell/src/desktop/daemon.rs cannot read the \
                     build it has to compare against."
                )
            });
        assert!(
            !literal.is_empty(),
            "TEND_BUILD_ID in packages/protocol/src/wire-vocabulary.ts is empty. Every daemon would read as \
             skewed and the shell would retire each one it starts."
        );
        literal
    })
}

/// The `code -> message` rows of `DAEMON_STATUS_ISSUE_WIRE_MESSAGES`, in
/// declaration order.
#[cfg(test)]
pub(crate) fn daemon_status_issue_wire_messages() -> Vec<(String, String)> {
    const ANCHOR: &str = "export const DAEMON_STATUS_ISSUE_WIRE_MESSAGES = {";
    let start = WIRE_VOCABULARY_SOURCE.find(ANCHOR).unwrap_or_else(|| {
        panic!(
            "packages/protocol/src/wire-vocabulary.ts no longer declares DAEMON_STATUS_ISSUE_WIRE_MESSAGES. \
             native/tend-shell/src/desktop/daemon.rs holds a byte-for-byte copy of that table and cannot \
             check itself against a table it cannot find — repoint this reader, do not \
             delete the check."
        )
    });
    let rest = &WIRE_VOCABULARY_SOURCE[start + ANCHOR.len()..];
    let end = rest.find("} as const").unwrap_or_else(|| {
        panic!(
            "DAEMON_STATUS_ISSUE_WIRE_MESSAGES in packages/protocol/src/wire-vocabulary.ts no longer closes with \
             `}} as const`, so native/tend-shell/src/desktop/daemon.rs cannot read the table it copies."
        )
    });
    let literals = quoted_literals(&strip_line_comments(&rest[..end]));
    assert!(
        !literals.is_empty() && literals.len() % 2 == 0,
        "could not read code/message pairs out of DAEMON_STATUS_ISSUE_WIRE_MESSAGES in \
         packages/protocol/src/wire-vocabulary.ts (found {} string literals). native/tend-shell/src/desktop/daemon.rs copies \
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
#[cfg(test)]
pub(crate) fn renderer_attachment_sentences() -> Vec<(&'static str, String)> {
    let mut found = Vec::new();
    for (path, source) in [
        ("apps/desktop/src/tauri-client.ts", TAURI_CLIENT_SOURCE),
        ("packages/protocol/src/client.ts", CLIENT_SOURCE),
    ] {
        for literal in quoted_literals(source) {
            if literal.starts_with("The Tend session attachment") {
                found.push((path, literal));
            }
        }
    }
    assert!(
        !found.is_empty(),
        "neither apps/desktop/src/tauri-client.ts nor packages/protocol/src/client.ts spells an attachment sentence any \
         more. native/tend-shell/src/desktop/attachment.rs writes ATTACHMENT_UNAVAILABLE_MESSAGE and the \
         renderer's decoder accepts the failure event only on an exact match — repoint this \
         reader, do not delete the check."
    );
    found
}

/// The shared build-identity verdict table.
///
/// The rule is implemented twice — `daemon.rs::is_build_identity` decides
/// whether the shell joins a daemon at all, `wire-vocabulary.ts`'s
/// `isBuildIdentity` decides whether the renderer calls its hello corrupt or
/// names it as skew — and the two have to agree. This is the agreement, held as
/// data both languages run rather than as source text either can quote: a
/// comment describing a literal is what disarmed the last cross-language pin in
/// this repository, and a comment cannot satisfy a table.
///
/// `include_str!` is again the load-bearing part — editing the JSON rebuilds
/// this crate, so the comparison cannot go stale.
#[cfg(test)]
pub(crate) fn build_identity_cases() -> Vec<(String, bool)> {
    #[derive(serde::Deserialize)]
    struct Case {
        value: String,
        accepted: bool,
    }
    #[derive(serde::Deserialize)]
    struct Table {
        cases: Vec<Case>,
    }

    let table: Table = serde_json::from_str(BUILD_IDENTITY_CASES)
        .expect("packages/protocol/src/build-identity-cases.json is not the shape both sides read");
    assert!(
        table.cases.iter().any(|case| case.accepted)
            && table.cases.iter().any(|case| !case.accepted),
        "packages/protocol/src/build-identity-cases.json must carry cases of both verdicts. A table \
         with only accepts, only rejects, or nothing at all agrees with any \
         implementation and pins none."
    );
    table
        .cases
        .into_iter()
        .map(|case| (case.value, case.accepted))
        .collect()
}

/// The artifact-generation half of the same cross-language verdict table.
#[cfg(test)]
pub(crate) fn artifact_generation_cases() -> Vec<(String, bool)> {
    #[derive(serde::Deserialize)]
    struct Case {
        value: String,
        accepted: bool,
    }
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Table {
        artifact_generation_cases: Vec<Case>,
    }

    let table: Table = serde_json::from_str(BUILD_IDENTITY_CASES)
        .expect("packages/protocol/src/build-identity-cases.json is not the shape both sides read");
    assert!(
        table
            .artifact_generation_cases
            .iter()
            .any(|case| case.accepted)
            && table
                .artifact_generation_cases
                .iter()
                .any(|case| !case.accepted),
        "the shared artifact-generation table must carry both verdicts"
    );
    table
        .artifact_generation_cases
        .into_iter()
        .map(|case| (case.value, case.accepted))
        .collect()
}
