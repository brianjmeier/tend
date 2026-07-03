//! Shared pure helpers used across multiple tend_*.rs modules.
//!
//! All functions here are stateless and have no module-local dependencies; they
//! were previously copy-pasted verbatim into each consumer. Centralising them
//! here removes the duplication and makes the one canonical implementation easy
//! to audit.

use serde_json::Value;
use std::path::{Path, PathBuf};

/// Return the first element of `values` that is non-empty after trimming, or
/// `None` if all elements are empty.
pub fn first_non_empty<'a>(values: &[&'a str]) -> Option<&'a str> {
    values
        .iter()
        .map(|value| value.trim())
        .find(|value| !value.is_empty())
}

/// Extract a trimmed, non-empty string field from a JSON `Value`, or `None`.
pub fn string_field<'a>(value: &'a Value, field: &str) -> Option<&'a str> {
    value
        .get(field)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

/// Resolve `.` and `..` components from `path` without requiring the path to
/// exist on disk.
pub fn normalize_path(path: &Path) -> PathBuf {
    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => {
                normalized.pop();
            }
            other => normalized.push(other.as_os_str()),
        }
    }
    normalized
}

/// Return `true` if `raw` contains a `..` path component (guards against
/// directory-traversal attacks on both POSIX and Windows separators).
pub fn has_parent_traversal(raw: &str) -> bool {
    raw.split(['/', '\\']).any(|part| part == "..")
}

/// Join two POSIX path segments, handling a bare-root left-hand side (`"/"`).
pub fn remote_posix_join(left: &str, right: &str) -> String {
    if left == "/" {
        format!("/{}", right.trim_matches('/'))
    } else {
        format!("{}/{}", left.trim_end_matches('/'), right.trim_matches('/'))
    }
}
