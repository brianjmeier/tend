//! Checks over what a branch changed: `scarf-diff` and `edge-tests`. Paths are relative to the
//! workspace (`crates/tend-sdk/src/lib.rs`).

/// The daemon root, where a new scarf is listed; a scarf change may touch it.
pub const DAEMON_ROOT: &str = "crates/tend-daemon/";

/// `cargo xtask scarf-diff <base>`: a change to `scarves/**` or `tools/**` touches no core crate.
pub fn scarf_diff(changed: &[String]) -> Vec<String> {
    let scarf_or_tool = changed.iter().any(|p| p.starts_with("scarves/") || p.starts_with("tools/"));
    if !scarf_or_tool {
        return Vec::new();
    }
    changed
        .iter()
        .filter(|p| p.starts_with("crates/") && !p.starts_with(DAEMON_ROOT))
        .map(|p| format!("{p}: a change to scarves/ or tools/ touches no core crate (only {DAEMON_ROOT} lists a new scarf)"))
        .collect()
}

/// Whether `path` is an edge test: `<crate>/tests/edge_from_<owner>.rs`.
pub fn is_edge_test(path: &str) -> bool {
    let mut parts = path.rsplit('/');
    let file = parts.next().unwrap_or_default();
    parts.next() == Some("tests") && parts.next().is_some() && file.starts_with("edge_from_") && file.ends_with(".rs")
}

pub const EDGE_SUBJECT: &str = "test(edge):";

/// A `test(edge):` commit touches nothing but edge tests.
pub fn edge_commit(sha: &str, subject: &str, touched: &[String]) -> Vec<String> {
    if !subject.starts_with(EDGE_SUBJECT) {
        return Vec::new();
    }
    touched.iter().filter(|p| !is_edge_test(p)).map(|p| format!("{sha} \"{subject}\" touches {p}, which is not an edge test")).collect()
}

/// An edge test is never ignored.
pub fn ignored_edge_tests(file: &str, text: &str) -> Vec<String> {
    text.lines()
        .enumerate()
        .filter(|(_, line)| line.trim_start().starts_with("#[ignore"))
        .map(|(n, _)| format!("{file}:{}: an edge test is ignored", n + 1))
        .collect()
}
