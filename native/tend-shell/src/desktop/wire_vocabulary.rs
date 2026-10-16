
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

pub(crate) fn tend_build_version() -> &'static str {
    static BUILD_VERSION: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    BUILD_VERSION.get_or_init(|| {
        const ANCHOR: &str = "export const TEND_BUILD_VERSION = ";
        let start = WIRE_VOCABULARY_SOURCE.find(ANCHOR).unwrap_or_else(|| {
            panic!(
                "packages/protocol/src/wire-vocabulary.ts no longer declares TEND_BUILD_VERSION. \
                 native/tend-shell/src/desktop/daemon.rs compares an answering daemon's build against the \
                 build id made from it to decide whether to retire it — repoint this reader, do not delete \
                 the check, or the shell silently stops replacing outdated daemons."
            )
        });
        let rest = &WIRE_VOCABULARY_SOURCE[start + ANCHOR.len()..];
        let literal = quoted_literals(rest.lines().next().unwrap_or(""))
            .into_iter()
            .next()
            .unwrap_or_else(|| {
                panic!(
                    "TEND_BUILD_VERSION in packages/protocol/src/wire-vocabulary.ts is no longer a double-quoted \
                     literal on its declaring line, so native/tend-shell/src/desktop/daemon.rs cannot read the \
                     build it has to compare against."
                )
            });
        assert!(
            !literal.is_empty(),
            "TEND_BUILD_VERSION in packages/protocol/src/wire-vocabulary.ts is empty. Every daemon would read as \
             skewed and the shell would retire each one it starts."
        );
        literal
    })
}

const CUTOVER_FLOOR_DECLARATION: &str = "export const TEND_CUTOVER_FLOOR = ";

pub(crate) fn tend_cutover_floor() -> &'static str {
    static CUTOVER_FLOOR: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    CUTOVER_FLOOR.get_or_init(|| {
        let start = WIRE_VOCABULARY_SOURCE.find(CUTOVER_FLOOR_DECLARATION).unwrap_or_else(|| {
            panic!(
                "packages/protocol/src/wire-vocabulary.ts no longer declares TEND_CUTOVER_FLOOR. \
                 native/tend-shell/src/desktop/updates.rs never offers a build below the cutover floor and \
                 native/tend-shell/src/desktop/update_stager.rs never stages one — repoint this reader, do not \
                 delete the check, or the shell hands out builds that cannot reach the new relay."
            )
        });
        let rest = &WIRE_VOCABULARY_SOURCE[start + CUTOVER_FLOOR_DECLARATION.len()..];
        let literal = quoted_literals(rest.lines().next().unwrap_or(""))
            .into_iter()
            .next()
            .unwrap_or_else(|| {
                panic!(
                    "TEND_CUTOVER_FLOOR in packages/protocol/src/wire-vocabulary.ts is no longer a double-quoted \
                     literal on its declaring line, so native/tend-shell/src/desktop/updates.rs cannot read the \
                     floor below which a build is never offered or kept."
                )
            });
        assert!(
            !literal.is_empty(),
            "TEND_CUTOVER_FLOOR in packages/protocol/src/wire-vocabulary.ts is empty. Every build would read as \
             below the floor and the shell would refuse every update it is offered."
        );
        literal
    })
}

fn build_id_of(version: &str, metadata: Option<&str>) -> String {
    match metadata {
        Some(metadata) => format!("{version}+{metadata}"),
        None => version.to_owned(),
    }
}

pub(crate) fn tend_build_id() -> &'static str {
    static BUILD_ID: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    BUILD_ID.get_or_init(|| build_id_of(tend_build_version(), option_env!("TEND_BUILD_METADATA")))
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
pub(crate) fn cutover_floor_cases() -> Vec<(String, String, bool)> {
    #[derive(serde::Deserialize)]
    struct Case {
        build: String,
        floor: String,
        below: bool,
    }
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Table {
        cutover_floor_cases: Vec<Case>,
    }

    let table: Table = serde_json::from_str(BUILD_IDENTITY_CASES)
        .expect("packages/protocol/src/build-identity-cases.json is not the shape both sides read");
    assert!(
        table.cutover_floor_cases.iter().any(|case| case.below)
            && table.cutover_floor_cases.iter().any(|case| !case.below),
        "packages/protocol/src/build-identity-cases.json must carry floor cases of both verdicts"
    );
    table
        .cutover_floor_cases
        .into_iter()
        .map(|case| (case.build, case.floor, case.below))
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

#[cfg(test)]
mod tests {
    use super::build_id_of;

    #[test]
    fn the_cutover_floor_is_the_literal_wire_vocabulary_declares() {
        let declaring = super::WIRE_VOCABULARY_SOURCE
            .lines()
            .find(|line| line.starts_with(super::CUTOVER_FLOOR_DECLARATION))
            .expect("wire-vocabulary.ts declares TEND_CUTOVER_FLOOR");
        assert_eq!(declaring, format!("{}\"{}\"", super::CUTOVER_FLOOR_DECLARATION, super::tend_cutover_floor()));
    }

    #[test]
    fn a_digested_build_is_the_version_and_the_digest_the_daemon_was_given() {
        assert_eq!(build_id_of("0.0.1-alpha.89", Some("7116fcd5ac14")), "0.0.1-alpha.89+7116fcd5ac14");
    }

    #[test]
    fn a_build_without_a_digest_is_the_bare_version() {
        assert_eq!(build_id_of("0.0.1-alpha.89", None), "0.0.1-alpha.89");
    }
}
