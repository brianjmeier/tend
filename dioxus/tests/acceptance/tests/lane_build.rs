#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use acceptance::lane::newer_source;

fn at(seconds: u64) -> SystemTime {
    SystemTime::UNIX_EPOCH + Duration::from_secs(seconds)
}

/// What cargo writes beside a binary it builds: the binary, then every file it was built from.
const DEP_INFO: &str = "/b/debug/daemon: /src/main.rs /src/a\\ folder/lib.rs /git/logs/HEAD\n";

fn stamps(files: &[(&str, u64)]) -> impl Fn(&Path) -> Option<SystemTime> {
    let files: BTreeMap<PathBuf, SystemTime> = files.iter().map(|(path, seconds)| (PathBuf::from(path), at(*seconds))).collect();
    move |path| files.get(path).copied()
}

#[test]
fn a_binary_built_after_every_file_it_is_built_from_is_the_trees() {
    let files = stamps(&[("/src/main.rs", 10), ("/src/a folder/lib.rs", 20), ("/git/logs/HEAD", 30)]);

    assert_eq!(newer_source(DEP_INFO, at(40), files), None);
}

#[test]
fn a_file_changed_after_the_binary_was_built_names_the_binary_stale() {
    let files = stamps(&[("/src/main.rs", 10), ("/src/a folder/lib.rs", 50), ("/git/logs/HEAD", 30)]);

    assert_eq!(newer_source(DEP_INFO, at(40), files), Some(PathBuf::from("/src/a folder/lib.rs")));
}

#[test]
fn a_file_the_binary_was_built_from_that_is_gone_names_the_binary_stale() {
    let files = stamps(&[("/src/main.rs", 10), ("/git/logs/HEAD", 30)]);

    assert_eq!(newer_source(DEP_INFO, at(40), files), Some(PathBuf::from("/src/a folder/lib.rs")));
}
