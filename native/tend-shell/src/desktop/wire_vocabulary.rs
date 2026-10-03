
const WIRE_VOCABULARY_SOURCE: &str = include_str!("../../../../packages/protocol/src/wire-vocabulary.ts");
#[cfg(test)]
const BUILD_IDENTITY_CASES: &str = include_str!("../../../../packages/protocol/src/build-identity-cases.json");
#[cfg(test)]
const TAURI_CLIENT_SOURCE: &str = include_str!("../../../../apps/desktop/src/tauri-client.ts");
#[cfg(test)]
const CLIENT_SOURCE: &str = include_str!("../../../../packages/protocol/src/client.ts");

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
